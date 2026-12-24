import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Rec from 'effect/Record';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import { AddFoods } from '../src/Day/AddFoods.command.ts';
import { AskEstimate } from '../src/Day/AskEstimate.command.ts';
import { EatPlanned } from '../src/Day/EatPlanned.command.ts';
import { EditMeal } from '../src/Day/EditMeal.command.ts';
import { LogMeal } from '../src/Day/LogMeal.command.ts';
import { MoveMeal } from '../src/Day/MoveMeal.command.ts';
import { NoteFast } from '../src/Day/NoteFast.command.ts';
import { PlanMeal } from '../src/Day/PlanMeal.command.ts';
import { ResizeMealItem } from '../src/Day/ResizeMealItem.command.ts';
import { SplitMeal } from '../src/Day/SplitMeal.command.ts';
import { planOf } from '../src/rules/planned.ts';
import { food, monday, noon, other, rice, tuesday } from './Day.fixtures.ts';

const chars = (length: number) => Str.repeat('x', length);
const THE_YEAR_2100 = Date.UTC(2100, 0);

type Fields = Readonly<Record<string, unknown>>;

/** What a command says of one field at its limits, and just past them. */
function limits(
  command: { readonly fields: Schema.Struct.Fields; readonly identifier: string },
  sent: Fields,
  cases: Readonly<Record<string, { readonly takes: readonly unknown[]; readonly refuses: readonly unknown[] }>>,
) {
  describe(command.identifier, () => {
    const accepts = Schema.is(Schema.Struct(command.fields));
    it('takes what a phone sends', () => {
      expect(accepts({ _tag: command.identifier, ...sent })).toBe(true);
    });
    it.each(Rec.toEntries(cases))('holds its %s', (field, { refuses, takes }) => {
      const answers = (values: readonly unknown[]) =>
        Arr.map(values, (value) => accepts({ _tag: command.identifier, ...sent, [field]: value }));
      expect(answers(takes)).toEqual(Arr.map(takes, () => true));
      expect(answers(refuses)).toEqual(Arr.map(refuses, () => false));
    });
  });
}

const ids = { takes: ['m', chars(64)], refuses: ['', chars(65)] };
/** Later than that, no calendar follows. */
const instants = { takes: [0, THE_YEAR_2100], refuses: [-1, 0.5, THE_YEAR_2100 + 1, 9e15] };
const names = { takes: ['x', chars(200)], refuses: ['', chars(201)] };

const riceWith = (change: Fields) => ({ ...rice, ...change });
const riceOf = (change: Fields) => riceWith({ portion: { ...rice.portion, ...change } });
/** A food as big as one can be. */
const most = { kcal: 100_000, proteinG: 100_000, carbG: 100_000, fatG: 100_000, fiberG: 100_000, alcoholG: 100_000 };
const biggest = riceOf({ ...most, quantity: 100_000, grams: 100_000 });
const tooMuch = Arr.map([...Rec.keys(most), 'quantity', 'grams'], (figure) => [riceOf({ [figure]: 100_001 })]);
const servings = {
  takes: [
    Arr.replicate(biggest, 100),
    [rice],
    Arr.replicate(rice, 100),
    [riceOf({ quantity: 0, grams: null, kcal: 0, proteinG: 0 })],
    [riceWith({ name: chars(200) })],
    [riceOf({ unit: chars(24) })],
  ],
  refuses: [
    [],
    Arr.replicate(rice, 101),
    [riceWith({ name: '' })],
    [riceWith({ name: chars(201) })],
    [riceOf({ unit: '' })],
    [riceOf({ unit: chars(25) })],
    [riceOf({ quantity: -1 })],
    [riceOf({ grams: -1 })],
    [riceOf({ kcal: -1 })],
    [riceOf({ kcal: 1.5 })],
    [riceOf({ alcoholG: -0.1 })],
    [riceOf({ fatG: 1e308 })],
    ...tooMuch,
  ],
};
const pear = other({ name: 'Pear', kcal: 60 });

const on = { day: monday, mealId: 'm-1' };

limits(
  LogMeal,
  {
    ...on,
    eatenAt: noon,
    mealType: 'lunch',
    source: 'manual',
    title: 'Rice',
    spread: 0,
    photos: [],
    items: [rice],
  },
  {
    mealId: ids,
    eatenAt: instants,
    title: names,
    spread: { takes: [0, 1], refuses: [-0.01, 1.01] },
    photos: { takes: [[chars(300)]], refuses: [[''], [chars(301)]] },
    items: {
      takes: [
        ...servings.takes,
        [riceWith({ confidence: 0 }), riceWith({ confidence: 1 })],
        [riceWith({ alternatives: Arr.replicate(pear, 10) })],
      ],
      refuses: [
        ...servings.refuses,
        [riceWith({ confidence: -0.1 })],
        [riceWith({ confidence: 1.1 })],
        [riceWith({ alternatives: Arr.replicate(pear, 11) })],
        [riceWith({ alternatives: [{ ...pear, kcal: -1 }] })],
        [riceWith({ alternatives: [{ ...pear, kcal: 100_001 }] })],
      ],
    },
  },
);

limits(AddFoods, { ...on, items: [rice] }, { mealId: ids, items: servings });

limits(EditMeal, on, { mealId: ids, title: names, eatenAt: instants });

const between = { from: monday, to: tuesday, mealId: 'm-1', eatenAt: noon, mealType: 'lunch' };
limits(MoveMeal, between, { mealId: ids, eatenAt: instants });
const dish = { title: 'Lentils', batchId: null };
limits(EatPlanned, { ...between, dish }, { mealId: ids, eatenAt: instants });

limits(
  ResizeMealItem,
  { ...on, itemId: 'm-1.0', quantity: 1 },
  {
    quantity: { takes: [0.1, 10_000], refuses: [0, -1, 10_000.1, Number.NaN] },
    unit: { takes: ['g', chars(24)], refuses: ['', chars(25)] },
  },
);

limits(
  SplitMeal,
  { ...on, itemIds: ['m-1.0'], newMealId: 'm-2' },
  {
    newMealId: ids,
    itemIds: { takes: [[chars(80)], Arr.replicate('m-1.0', 100)], refuses: [[''], [chars(81)], Arr.replicate('m-1.0', 101)] },
  },
);

const photo = (change: Fields) => ({
  _tag: 'NewMeal',
  evidence: { _tag: 'Photo', key: 'sam/m-1/0.jpg', note: null, depth: null, ...change },
});
const depth = (distanceCm: number, frameWidthCm: number) => photo({ depth: { distanceCm, frameWidthCm } });
const spoken = (text: string) => ({ _tag: 'NewMeal', evidence: { _tag: 'Words', text, spoken: true } });
const more = (text: string) => ({ _tag: 'MoreFoods', text });
const correction = (text: string) => ({ _tag: 'Correction', text });
const long = chars(1000);

limits(
  AskEstimate,
  { ...on, readingId: 'r-1', aim: more('a flan'), eatenAt: noon, language: 'en' },
  {
    mealId: ids,
    readingId: ids,
    eatenAt: instants,
    language: { takes: ['en', 'fr'], refuses: ['de'] },
    aim: {
      takes: [
        spoken(long),
        more(long),
        correction(long),
        photo({ key: chars(300), note: chars(500) }),
        depth(0.1, 0.1),
        depth(300, 200),
      ],
      refuses: [
        spoken(''),
        spoken(`${long}x`),
        more(''),
        more(`${long}x`),
        correction(''),
        correction(`${long}x`),
        photo({ key: '' }),
        photo({ key: chars(301) }),
        photo({ note: chars(501) }),
        depth(0, 30),
        depth(300.1, 30),
        depth(40, 0),
        depth(40, 200.1),
      ],
    },
  },
);

const moments = { takes: ['breakfast', 'lunch', 'dinner'], refuses: ['snack', 'brunch'] };
limits(NoteFast, { day: monday, mealType: 'lunch', fasted: true }, { mealType: moments });

const { doneMealId: _made, ...soup } = planOf({ title: 'Soup', totalKcal: 300 });
const leek = { name: 'Leek', quantity: null, alternative: null };
const planWith = (change: Fields) => ({ ...soup, ...change });

limits(
  PlanMeal,
  { day: monday, mealType: 'lunch', plan: soup },
  {
    plan: {
      takes: [
        planWith({ title: chars(200), totalKcal: 0, proteinG: 0 }),
        planWith({ minutes: 1 }),
        planWith({ totalKcal: 100_000, carbG: 100_000 }),
        planWith({ ingredients: Arr.replicate({ name: chars(200), quantity: chars(200), alternative: chars(200) }, 100) }),
        planWith({ description: long, note: long, batchId: chars(64) }),
        planWith({ steps: Arr.replicate(long, 100) }),
      ],
      refuses: [
        planWith({ title: '' }),
        planWith({ title: chars(201) }),
        planWith({ totalKcal: -1 }),
        planWith({ fiberG: -0.1 }),
        planWith({ totalKcal: 100_001 }),
        planWith({ carbG: 1e308 }),
        planWith({ minutes: 0 }),
        planWith({ minutes: -5 }),
        planWith({ minutes: 1.5 }),
        planWith({ ingredients: [{ ...leek, name: '' }] }),
        planWith({ ingredients: [{ ...leek, name: chars(201) }] }),
        planWith({ ingredients: [{ ...leek, quantity: chars(201) }] }),
        planWith({ ingredients: [{ ...leek, alternative: chars(201) }] }),
        planWith({ ingredients: Arr.replicate(leek, 101) }),
        planWith({ description: `${long}x` }),
        planWith({ note: `${long}x` }),
        planWith({ batchId: '' }),
        planWith({ batchId: chars(65) }),
        planWith({ steps: [`${long}x`] }),
        planWith({ steps: Arr.replicate('Stir', 101) }),
      ],
    },
  },
);

// A food kept from before these limits can be logged again.
it('a food as the model gives it fits a meal', () => {
  expect(Schema.is(LogMeal.fields.items)([food({ name: 'Rice', kcal: 180, alternatives: [pear] })])).toBe(true);
});
