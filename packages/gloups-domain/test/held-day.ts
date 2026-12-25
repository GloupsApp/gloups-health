import type * as Aggregate from '@alchemy.run/domain/Aggregate';
import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';

import { EstimateAsked } from '../src/Day/AskEstimate.command.ts';
import type { Day } from '../src/Day/Day.aggregate.ts';
import { PlanEaten } from '../src/Day/EatPlanned.command.ts';
import { EstimateFailed } from '../src/Day/FailEstimate.command.ts';
import { MealLogged } from '../src/Day/LogMeal.command.ts';
import { newMeal } from '../src/Day/Meal.ts';
import { MealPlanned } from '../src/Day/PlanMeal.command.ts';
import type { Aim } from '../src/Day/Reading.ts';
import { FoodSpotted } from '../src/Day/SpotFood.command.ts';
import { MealType } from '../src/rules/meal.ts';
import { planOf } from '../src/rules/planned.ts';
import { chicken, lunch, noon, rice } from './Day.fixtures.ts';

const upToThree = Schema.isMaxLength(3);

/** What a random day holds, of meals with one of these names: few enough for what is held and what is sent to meet. */
export const heldDay = <const Names extends readonly [string, ...string[]]>(names: Names) => {
  const MealId = Schema.Literals(names);
  return Schema.Struct({
    meals: Schema.Array(MealId).check(upToThree),
    readings: Schema.Array(
      Schema.Struct({
        id: Schema.Literals(['r-1', 'r-2', 'r-3']),
        mealId: MealId,
        fromPhoto: Schema.Boolean,
        spotted: Schema.Boolean,
        failed: Schema.Boolean,
      }),
    ).check(upToThree),
    plans: Schema.Array(
      Schema.Struct({
        mealType: MealType,
        eatenAs: Schema.NullOr(MealId),
        batchId: Schema.NullOr(Schema.Literals(['b-1', 'b-2'])),
      }),
    ).check(upToThree),
  });
};
export type HeldDay = ReturnType<typeof heldDay>['Type'];

export const words = { _tag: 'NewMeal', evidence: { _tag: 'Words', text: 'rice', spoken: false } } as const;
export const photoOf = ({ at, mealId }: { readonly mealId: string; readonly at: number }): Aim => ({
  _tag: 'NewMeal',
  evidence: { _tag: 'Photo', key: `sam/${mealId}/${at}.jpg`, note: null, depth: null },
});

type DayEvent = Aggregate.EventOf<typeof Day>;

/** A plate being read, of a meal that is there or not. */
function readingOf(
  { failed, fromPhoto, id: readingId, mealId, spotted }: HeldDay['readings'][number],
  isThere: boolean,
) {
  const aim = fromPhoto ? photoOf({ mealId, at: 0 }) : words;
  const events: DayEvent[] = [
    EstimateAsked.make({
      readingId,
      mealId,
      aim: isThere ? { _tag: 'MoreFoods', text: 'a flan' } : aim,
      eatenAt: noon,
      language: 'en',
    }),
  ];
  if (spotted) events.push(FoodSpotted.make({ readingId, food: rice }));
  if (failed) events.push(EstimateFailed.make({ readingId, reason: 'no_food' }));
  return events;
}

/** How the day came to hold it. */
export function historyOf({ meals, plans, readings }: HeldDay): DayEvent[] {
  const once = Arr.dedupeWith(readings, (one, two) => one.id === two.id);
  return [
    ...Arr.map(meals, (id) => MealLogged.make({ meal: newMeal({ ...lunch, id, foods: [rice, chicken] }) })),
    ...Arr.flatMap(once, (reading) => readingOf(reading, Arr.contains(meals, reading.mealId))),
    ...Arr.flatMap(plans, ({ batchId, eatenAs, mealType }) => [
      MealPlanned.make({ plan: { ...planOf({ title: 'Lentils', totalKcal: 500, batchId }), mealType } }),
      ...(eatenAs === null ? [] : [PlanEaten.make({ mealType, mealId: eatenAs })]),
    ]),
  ];
}
