import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { lineOn, rescaledLine, resizedLine, type Scaling, swappedLine } from '../src/Day/figures.ts';
import { FoodInput } from '../src/Day/limits.ts';
import type { DayLine } from '../src/Day/Meal.ts';
import { eatenShares, scaleSizes } from '../src/rules/meal.ts';
import { food, other, portion } from './Day.fixtures.ts';

const served: Scaling = { scaleFactor: 1, eatenShare: 1 };
const half: Scaling = { scaleFactor: 1, eatenShare: 0.5 };
const apple = { ...food({ name: 'Apple', kcal: 95, alternatives: [other({ name: 'Nectarine', kcal: 63 })] }), id: 'm-1.0' };

const Figure = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 800 }));
const Line = Schema.Struct({
  kcal: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 5_000 })),
  quantity: Schema.Finite.check(Schema.isBetween({ minimum: 0.1, maximum: 2_000 })),
  proteinG: Figure,
  carbG: Figure,
});
/** Each answer sets the reference or the share, and leaves the other as it was. */
const Answers = Schema.Array(
  Schema.Union([
    Schema.Struct({ scaleFactor: Schema.Literals([scaleSizes.smaller, scaleSizes.asIs, scaleSizes.larger]) }),
    Schema.Struct({
      eatenShare: Schema.Literals([
        eatenShares.all,
        eatenShares.quarterLeft,
        eatenShares.halfLeft,
        eatenShares.mostLeft,
      ]),
    }),
  ]),
).check(Schema.isMaxLength(8));

/** What can be said of a line again and again, with no reason to it. */
const Resizes = Schema.Array(
  Schema.Struct({
    quantity: Schema.Literals([1e-300, 1e-9, 0.1, 3, 10_000]),
    unit: Schema.Literals(['g', 'piece']),
    scaleFactor: Schema.Literals([scaleSizes.smaller, scaleSizes.asIs, scaleSizes.larger]),
    eatenShare: Schema.Literals([eatenShares.all, eatenShares.mostLeft]),
  }),
).check(Schema.isMaxLength(12));

const answered = (line: DayLine, answers: typeof Answers.Type) =>
  Arr.reduce(answers, { line, scaling: served }, (before, answer) => {
    const scaling = { ...before.scaling, ...answer };
    return { line: rescaledLine(before.line, scaling), scaling };
  });

describe('rescaledLine', () => {
  it.effect.prop(
    'gives the same figures whatever was answered on the way, and all of them back',
    { given: Line, answers: Answers },
    ({ answers, given: { carbG, kcal, proteinG, quantity } }) =>
      Effect.sync(() => {
        const line = lineOn(
          { ...apple, portion: { ...portion({ kcal, quantity }), proteinG, carbG } },
          served,
        );
        const last = answered(line, answers);
        expect(last.line).toEqual(rescaledLine(line, last.scaling));
        expect(rescaledLine(last.line, served)).toEqual(line);
      }),
  );

  it('moves the figures by the reference, and the quantity by the share alone', () => {
    const line = rescaledLine(lineOn(apple, served), { scaleFactor: 0.72, eatenShare: 0.5 });
    expect(line.portion).toEqual({
      quantity: 50,
      unit: 'g',
      grams: 50,
      kcal: 34,
      proteinG: 3.6,
      carbG: 7.2,
      fatG: 1.8,
      fiberG: 0.7,
      alcoholG: 0,
    });
    expect(line.alternatives).toMatchObject([{ name: 'Nectarine', kcal: 23, carbG: 5.4 }]);
  });
});

describe('a food changed on a meal already rescaled', () => {
  it('counts as it is said, and grows back when nothing was left after all', () => {
    const line = resizedLine(rescaledLine(lineOn(apple, served), half), {
      quantity: 100,
      unit: undefined,
      scaling: half,
    });
    expect(line.portion).toMatchObject({ quantity: 100, grams: 100, kcal: 96 });
    expect(rescaledLine(line, served).portion).toMatchObject({ quantity: 200, grams: 200, kcal: 192 });
  });

  it.effect.prop(
    'never grows past what a meal can be logged with, however often it is resized',
    { given: Line, resizes: Resizes },
    ({ given: { carbG, kcal, proteinG, quantity }, resizes }) =>
      Effect.sync(() => {
        const first = lineOn({ ...apple, portion: { ...portion({ kcal, quantity }), proteinG, carbG } }, served);
        const { line } = Arr.reduce(resizes, { line: first }, (before, { quantity: next, unit, ...scaling }) => ({
          line: resizedLine(rescaledLine(before.line, scaling), { quantity: next, unit, scaling }),
        }));
        // Its share left is said back: what was served is the most there is.
        const { alternatives, portion: whole } = rescaledLine(line, served);
        const fits = Schema.is(Schema.Struct({ portion: FoodInput.fields.portion, alternatives: FoodInput.fields.alternatives }));
        expect(fits({ portion: line.portion, alternatives: line.alternatives })).toBe(true);
        expect(fits({ portion: whole, alternatives })).toBe(true);
      }),
  );

  it('keeps an unknown weight unknown', () => {
    const slice = { ...apple, portion: { ...portion({ kcal: 95, quantity: 1 }), grams: null } };
    expect(rescaledLine(lineOn(slice, half), served).portion).toMatchObject({ quantity: 2, grams: null, kcal: 190 });
  });

  it('is swapped for as much of the other food as counts, and back', () => {
    const line = rescaledLine(lineOn(apple, served), half);
    const nectarine = swappedLine(line, 'Nectarine');
    expect(nectarine).toMatchObject({ name: 'Nectarine', confidence: 1, portion: { quantity: 50, kcal: 32 } });
    expect(rescaledLine(nectarine, served)).toMatchObject({ name: 'Nectarine', portion: { quantity: 100, kcal: 63 } });
    expect(rescaledLine(swappedLine(nectarine, 'Apple'), served)).toEqual({ ...lineOn(apple, served), confidence: 1 });
  });
});

describe('the other foods a line could be', () => {
  it('are for as much as the line is', () => {
    const more = resizedLine(lineOn(apple, served), { quantity: 200, unit: undefined, scaling: served });
    expect(more.alternatives).toMatchObject([{ name: 'Nectarine', kcal: 126 }]);
    expect(swappedLine(more, 'Nectarine').portion).toMatchObject({ quantity: 200, kcal: 126 });
  });

  it('stay as they are when only the unit changes, or when there was nothing to scale from', () => {
    const inPieces = resizedLine(lineOn(apple, served), { quantity: 1, unit: 'pièce', scaling: served });
    expect(inPieces.alternatives).toEqual(apple.alternatives);
    const nothing = lineOn({ ...apple, portion: portion({ kcal: 95, quantity: 0 }) }, served);
    expect(resizedLine(nothing, { quantity: 2, unit: 'g', scaling: served })).toMatchObject({
      portion: { quantity: 2, kcal: 95 },
      alternatives: apple.alternatives,
    });
  });

  it('leave the line as it was when none has that name', () => {
    expect(swappedLine(lineOn(apple, half), 'Pear')).toEqual(lineOn(apple, half));
  });
});
