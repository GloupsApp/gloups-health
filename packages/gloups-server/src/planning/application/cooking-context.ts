import type { DaySummary, Kitchen, MealType } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { DayBudget } from '../domain/batch';

export interface CookingBrief {
  readonly kitchen: Kitchen;
  readonly skipped: MealType[];
  readonly budget: DayBudget;
  readonly recentTitles: string[];
}

export interface DaysBrief {
  readonly kitchen: Kitchen;
  readonly skipped: MealType[];
  readonly timeZone: string;
  /** One summary per date asked for, in the same order. */
  readonly summaries: DaySummary[];
  readonly recentTitles: string[];
}

/** What a session has to know about the person it feeds. */
export class CookingContext extends Context.Service<
  CookingContext,
  {
    read(userId: UserId, now: Date): Effect.Effect<CookingBrief>;
    readDays(userId: UserId, dates: readonly string[], now: Date): Effect.Effect<DaysBrief>;
  }
>()('@gloups/server/planning/application/cooking-context/CookingContext') {}
