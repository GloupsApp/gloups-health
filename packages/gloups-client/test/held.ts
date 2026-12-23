import { Body } from '@gloups/domain/Body/Body.aggregate';
import { WeighedIn } from '@gloups/domain/Body/WeighIn.command';
import { EstimateAsked } from '@gloups/domain/Day/AskEstimate.command';
import { Day } from '@gloups/domain/Day/Day.aggregate';
import { EstimateFailed } from '@gloups/domain/Day/FailEstimate.command';
import { MealLogged } from '@gloups/domain/Day/LogMeal.command';
import { newMeal } from '@gloups/domain/Day/Meal';
import { MealPlanned } from '@gloups/domain/Day/PlanMeal.command';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { planOf } from '@gloups/domain/rules/planned';
import * as Effect from 'effect/Effect';

import { chicken, monday, noon, photographed, rice, sam, tuesday } from './fixtures.ts';
import { subscribed } from './phone.ts';

export const lunch = {
  eatenAt: noon,
  mealType: 'lunch',
  source: 'photo',
  title: 'Rice and chicken',
  model: 'a-model',
  spread: 0.1,
  scale: 'a 26 cm plate',
  photos: [],
  foods: [rice, chicken, { ...rice, name: 'Oil', hidden: true }],
} as const;

const onMonday = [
  MealLogged.make({ meal: newMeal({ ...lunch, id: 'm-1' }) }),
  MealLogged.make({ meal: newMeal({ ...lunch, id: 'm-2', mealType: 'snack', foods: [rice] }) }),
  EstimateAsked.make({ readingId: 'r-1', mealId: 'p-1', aim: photographed('p-1').aim, eatenAt: noon, language: 'en' }),
  EstimateFailed.make({ readingId: 'r-1', reason: 'unavailable' }),
  MealPlanned.make({ plan: { ...planOf({ title: 'Lentils', totalKcal: 500 }), mealType: 'dinner' } }),
];
const onTuesday = [MealLogged.make({ meal: newMeal({ ...lunch, id: 'm-3' }) })];
/** It also dates the body, by the server's clock. */
const weighed = [WeighedIn.make({ at: noon, kg: 72 })];

/** Two days with something on them for each write to change, and a body, of someone who pays. */
export const hold = Effect.gen(function* () {
  yield* subscribed;
  const days = yield* Day;
  const bodies = yield* Body;
  yield* days.import(monday, onMonday, { commandId: 'held' });
  yield* days.import(tuesday, onTuesday, { commandId: 'held' });
  yield* bodies.import(sam, weighed, { commandId: 'held' });

  // A sheet follows its days and bodies a moment later.
  const api = yield* GloupsApi.Client;
  yield* api.DaySheet.get(monday, { atLeast: { stream: `Day/${monday}`, version: onMonday.length } });
  yield* api.DaySheet.get(tuesday, { atLeast: { stream: `Day/${tuesday}`, version: onTuesday.length } });
  yield* api.BodySheet.get(sam, { atLeast: { stream: `Body/${sam}`, version: weighed.length } });
  yield* api.Me.get(sam, { atLeast: { stream: `Account/${sam}`, version: 1 } });
});

/** What the server holds. */
export const onServer = Effect.gen(function* () {
  const days = yield* Day;
  const bodies = yield* Body;
  return { monday: yield* days.get(monday), tuesday: yield* days.get(tuesday), body: yield* bodies.get(sam) };
});
export type Held = Effect.Success<typeof onServer>;
