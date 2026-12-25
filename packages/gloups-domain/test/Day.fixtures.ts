import * as Domain from '@alchemy.run/domain';
import { Story } from '@alchemy.run/domain/Story';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import { DurableClock } from 'effect/workflow';

import { Account } from '../src/Account/Account.aggregate.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { AskingEstimate } from '../src/Day/AskingEstimate.decision.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { DaySheet, DaySheetLive } from '../src/Day/DaySheet.view.ts';
import { EatingPlanned } from '../src/Day/EatingPlanned.decision.ts';
import { MealLogged } from '../src/Day/LogMeal.command.ts';
import { newMeal } from '../src/Day/Meal.ts';
import { MovingMeal } from '../src/Day/MovingMeal.decision.ts';
import { PersonId } from '../src/Person.id.ts';
import type { Alternative, Food, Portion } from '../src/rules/meal.ts';

/** The days, and the account their readings are counted on. */
export class Days extends Domain.Model('Days', {
  aggregates: [Day, Account],
  decisions: [MovingMeal, EatingPlanned, AskingEstimate],
  views: [DaySheet],
}) {}

export const story = Story.make(Days, { layer: DaySheetLive });

/** A saga waits on the durable clock, which is the story's from here: on a host it always is. */
export const onStoryTime = Effect.provideService(DurableClock.InMemoryThreshold, Duration.zero);

export const sam = PersonId.make('sam');
export const alex = PersonId.make('alex');
export const asSam = Story.provide(CurrentPerson, { personId: sam });
export const asAlex = Story.provide(CurrentPerson, { personId: alex });

export const monday = dayOf(sam, '2026-12-21');
export const tuesday = dayOf(sam, '2026-12-22');
export const day = Day.ref(monday);
export const noon = Date.UTC(2026, 11, 21, 12);

/** Whatever it weighs, so a story reads only the figures it is about. */
export const portion = ({ kcal, quantity = 100 }: { readonly kcal: number; readonly quantity?: number }): Portion => ({
  quantity,
  unit: 'g',
  grams: quantity,
  kcal,
  proteinG: 10,
  carbG: 20,
  fatG: 5,
  fiberG: 2,
  alcoholG: 0,
});

export const other = (food: Pick<Alternative, 'name' | 'kcal'>): Alternative => ({
  ...food,
  proteinG: 1,
  carbG: 15,
  fatG: 0.5,
  fiberG: 2.4,
  alcoholG: 0,
});

export const food = ({ kcal, ...food }: { readonly name: string; readonly kcal: number } & Partial<Food>): Food => ({
  hidden: false,
  confidence: 0.8,
  alternatives: [],
  portion: portion({ kcal }),
  ...food,
});

export const rice = food({ name: 'Rice', kcal: 180 });
export const chicken = food({ name: 'Chicken', kcal: 130 });

/** A lunch read from a photo, which was measured against a plate. */
export const lunch = {
  id: 'm-1',
  eatenAt: noon,
  mealType: 'lunch',
  source: 'photo',
  title: 'Rice and chicken',
  model: 'a-model',
  spread: 0.1,
  scale: 'a 26 cm plate',
  photos: ['sam/m-1/0.jpg'],
} as const;

export const logged = (...foods: readonly Food[]) => MealLogged.make({ meal: newMeal({ ...lunch, foods }) });
/** The same lunch, of rice and chicken. */
export const lunchLogged = logged(rice, chicken);
