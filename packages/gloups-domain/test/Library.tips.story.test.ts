import * as Domain from '@alchemy.run/domain';
import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import type { Tip } from '../src/Ai/TipAnswer.ts';
import { type TipBrief, TipWriter } from '../src/Ai/TipWriter.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { ProfileSaved } from '../src/Body/SaveProfile.command.ts';
import { EstimateAsked } from '../src/Day/AskEstimate.command.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { DayId } from '../src/Day/Day.id.ts';
import { EstimateFailed } from '../src/Day/FailEstimate.command.ts';
import { saidOf } from '../src/Day/Meal.ts';
import { MealNotFound } from '../src/Day/MealNotFound.rejection.ts';
import type { Aim } from '../src/Day/Reading.ts';
import { MealItemResized, ResizeMealItem } from '../src/Day/ResizeMealItem.command.ts';
import { MealTips, MealTipsLive } from '../src/Library/MealTips.query.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { Session } from '../src/Session.middleware.ts';
import { Throttle } from '../src/Throttle.middleware.ts';
import { asAlex, asSam, day, food, logged, monday, noon, portion, sam } from './Day.fixtures.ts';

class Tipping extends Domain.Model('Tipping', { aggregates: [Day, Body], queries: [MealTips] }) {}

const half: Tip = { text: 'Half the sauce.', kind: 'resize', line: 1, quantity: 50, name: '' };

/** A model that always proposes the same, and what it was told. */
function proposing(...tips: readonly Tip[]) {
  const briefs: TipBrief[] = [];
  const writer = Layer.succeed(TipWriter, {
    write: (brief) =>
      Effect.sync(() => {
        briefs.push(brief);
        return tips;
      }),
  });
  return { briefs, story: Story.make(Tipping, { layer: MealTipsLive.pipe(Layer.provide(writer)) }) };
}

const oil = food({ name: 'Oil', kcal: 90, hidden: true });
const sauce = food({ name: 'Sauce', kcal: 361 });
const plate = logged(oil, sauce);
const question = { day: monday, mealId: 'm-1', language: 'fr' } as const;
const asked = (aim: Aim) =>
  EstimateAsked.make({ readingId: 'r-1', mealId: 'm-1', aim, eatenAt: noon, language: 'fr' });
const words: Aim = { _tag: 'NewMeal', evidence: { _tag: 'Words', text: 'rice', spoken: false } };
const failed = EstimateFailed.make({ readingId: 'r-1', reason: 'unavailable' });
const profile = {
  sex: 'female',
  birthYear: 1990,
  heightCm: 168,
  weightKg: 75,
  activityLevel: 'light',
  goal: 'lose',
  rateKgPerWeek: 0.25,
  targetWeightKg: 68,
  timeZone: 'Europe/Paris',
  expecting: false,
  skippedMoments: [],
} as const;

describe('MealTips', () => {
  it.effect('says what taking a proposal changes, and taking it changes just that', () => {
    const { story } = proposing(half);
    const line = { ...sauce, id: 'm-1.1', unscaled: null };
    const portionLeft = { quantity: 50, unit: 'g', grams: 50, kcal: 181, proteinG: 5, carbG: 10, fatG: 2.5, fiberG: 1, alcoholG: 0 };
    return story(
      asSam,
      Story.given(day, plate),
      Story.query(MealTips, question, (tips) => {
        expect(tips).toEqual([
          {
            text: 'Half the sauce.',
            action: { kind: 'resize', itemId: 'm-1.1', quantity: 50 },
            deltaKcal: portionLeft.kcal - sauce.portion.kcal,
            deltaProteinG: portionLeft.proteinG - sauce.portion.proteinG,
          },
        ]);
      }),
      Story.when(ResizeMealItem.make({ day: monday, mealId: 'm-1', itemId: 'm-1.1', quantity: 50, choice: true })),
      Story.then(
        day,
        MealItemResized.make({
          mealId: 'm-1',
          itemId: 'm-1.1',
          item: { ...line, portion: portionLeft },
          said: saidOf(sauce),
          choice: true,
        }),
      ),
    );
  });

  it.effect('asks about the foods that were seen, on a day that counts the meal', () => {
    const { briefs, story } = proposing();
    return story(
      asSam,
      Story.given(Body.ref(sam), ProfileSaved.make({ profile })),
      Story.given(day, plate),
      Story.query(MealTips, question, []),
    ).pipe(
      Effect.andThen(
        Effect.sync(() => {
          expect(briefs).toHaveLength(1);
          expect(briefs[0]).toMatchObject({
            person: sam,
            language: 'fr',
            goal: 'lose',
            title: 'Rice and chicken',
            totalKcal: 451,
            lines: [{ name: 'Sauce', portion: portion({ kcal: 361 }) }],
            day: { consumedKcal: 451, meals: [{ id: 'm-1' }] },
          });
        }),
      ),
    );
  });

  it.effect('takes a goal of staying as they are from someone without a profile', () => {
    const { briefs, story } = proposing();
    return story(asSam, Story.given(day, plate), Story.query(MealTips, question, [])).pipe(
      Effect.andThen(
        Effect.sync(() => {
          expect(briefs).toMatchObject([{ goal: 'maintain' }]);
        }),
      ),
    );
  });

  it.effect.each([
    { what: 'fat was only assumed', events: [logged(oil)] },
    { what: 'the meal is still being read', events: [asked(words)] },
    { what: 'the meal is being put right', events: [plate, asked({ _tag: 'Correction', text: 'no oil' })] },
  ])('asks the model nothing while $what', ({ events }) => {
    const { briefs, story } = proposing(half);
    return story(asSam, Story.given(day, ...events), Story.query(MealTips, question, [])).pipe(
      Effect.andThen(
        Effect.sync(() => {
          expect(briefs).toEqual([]);
        }),
      ),
    );
  });

  it.effect('still answers for a meal whose correction failed', () => {
    const { story } = proposing(half);
    return story(
      asSam,
      Story.given(day, plate, asked({ _tag: 'Correction', text: 'no oil' }), failed),
      Story.query(MealTips, question, (tips) => {
        expect(tips).toHaveLength(1);
      }),
    );
  });

  it.effect('refuses a meal that is not there, or that nothing came of', () => {
    const { story } = proposing(half);
    return story(
      asSam,
      Story.query(MealTips, question),
      Story.rejected(MealNotFound.make()),
      Story.given(day, asked(words), failed),
      Story.query(MealTips, question),
      Story.rejected(MealNotFound.make()),
    );
  });

  it.effect("refuses someone else's day, and one that no calendar has", () => {
    const { briefs, story } = proposing(half);
    return story(
      asAlex,
      Story.given(day, plate),
      Story.query(MealTips, question),
      Story.rejected(NotYours.make()),
      asSam,
      Story.query(MealTips, { ...question, day: DayId.make('sam.someday') }),
      Story.rejected(NotYours.make()),
    ).pipe(
      Effect.andThen(
        Effect.sync(() => {
          expect(briefs).toEqual([]);
        }),
      ),
    );
  });

  it('asks who is there, then how often, before it asks the model', () => {
    expect(MealTips.middleware).toEqual([Session, Throttle]);
  });
});
