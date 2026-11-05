import type { Kitchen, MealType } from '@mioum/contracts';
import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { DayBudget } from '../domain/batch';

export interface CookingBrief {
  readonly kitchen: Kitchen;
  readonly skipped: MealType[];
  readonly budget: DayBudget;
  readonly recentTitles: string[];
}

/** What a session has to know about the person it feeds. */
export class CookingContext extends Context.Service<
  CookingContext,
  {
    read(userId: UserId, now: Date): Effect.Effect<CookingBrief>;
  }
>()('gloups/planning/CookingContext') {}
