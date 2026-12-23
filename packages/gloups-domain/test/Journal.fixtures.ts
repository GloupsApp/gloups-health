import * as Domain from '@alchemy.run/domain';
import { Story } from '@alchemy.run/domain/Story';
import * as Arr from 'effect/Array';
import * as Layer from 'effect/Layer';

import { Account } from '../src/Account/Account.aggregate.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { AskingEstimate } from '../src/Day/AskingEstimate.decision.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { DaySheet, DaySheetLive } from '../src/Day/DaySheet.view.ts';
import { EatingPlanned } from '../src/Day/EatingPlanned.decision.ts';
import { MealLogged } from '../src/Day/LogMeal.command.ts';
import { type DayMeal, newMeal } from '../src/Day/Meal.ts';
import { MovingMeal } from '../src/Day/MovingMeal.decision.ts';
import { Habits, HabitsLive } from '../src/Journal/Habits.view.ts';
import { MealHistory, MealHistoryLive } from '../src/Journal/MealHistory.query.ts';
import { MonthBook, MonthBookLive } from '../src/Journal/MonthBook.view.ts';
import { ReviewingBudget, ReviewingBudgetLive } from '../src/Journal/ReviewingBudget.policy.ts';
import { Shelf, ShelfLive } from '../src/Journal/Shelf.view.ts';
import { WeekPlan, WeekPlanLive } from '../src/Journal/WeekPlan.view.ts';
import type { Food } from '../src/rules/meal.ts';
import { rice } from './Day.fixtures.ts';

/** What the erasure will do to a day. */
export class DeleteDay extends Domain.Rewrite('DeleteDay', { of: Day, delete: true }) {}

export class Journal extends Domain.Model('Journal', {
  aggregates: [Day, Account, Body],
  decisions: [MovingMeal, EatingPlanned, AskingEstimate],
  views: [DaySheet, MonthBook, WeekPlan, Shelf, Habits],
  policies: [ReviewingBudget],
  queries: [MealHistory],
  rewrites: [DeleteDay],
}) {}

export const handlers = Layer.mergeAll(
  DaySheetLive,
  MonthBookLive,
  WeekPlanLive,
  ShelfLive,
  HabitsLive,
  MealHistoryLive,
  ReviewingBudgetLive,
);

export const story = Story.make(Journal, { layer: handlers });

/** Noon that day, by UTC. */
export const noonOn = (date: string) => Date.parse(`${date}T12:00:00.000Z`);

interface Eaten extends Partial<Omit<DayMeal, 'items' | 'nextLine' | 'scaleFactor' | 'eatenShare'>> {
  readonly id: string;
  readonly eatenAt: number;
  readonly foods?: readonly Food[];
}

/** A lunch of rice, unless told otherwise. */
export const meal = ({ foods = [rice], ...said }: Eaten): DayMeal =>
  newMeal({
    mealType: 'lunch',
    source: 'text',
    title: 'Rice',
    model: 'a-model',
    spread: 0.1,
    scale: null,
    photos: [],
    foods,
    ...said,
  });

export const eaten = (...meals: readonly Eaten[]) => Arr.map(meals, (one) => MealLogged.make({ meal: meal(one) }));
