import type { Meal } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { MealEntry, SourceMeal } from '../domain/planned-meal';

/** What planning needs from the meals a person has logged. */
export class MealJournal extends Context.Service<
  MealJournal,
  {
    find(userId: UserId, mealId: string): Effect.Effect<Meal | undefined>;
    findSource(userId: UserId, mealId: string): Effect.Effect<SourceMeal | undefined>;
    record(userId: UserId, entry: MealEntry, now: Date): Effect.Effect<Meal>;
  }
>()('@gloups/server/planning/application/meal-journal/MealJournal') {}
