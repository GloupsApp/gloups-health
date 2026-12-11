import type { Meal, MealType } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { ActivityReading, DayProfile, HistoryProfile, HistoryRecord } from '../domain/day';

export interface HistoryOptions {
  readonly before?: Date;
  readonly limit: number;
  readonly query?: string;
}

/** Where the days of the journal are read from. */
export class DayRecords extends Context.Service<
  DayRecords,
  {
    profile(userId: UserId): Effect.Effect<DayProfile | undefined>;
    /** The correction in force today. */
    currentAdjust(userId: UserId): Effect.Effect<number>;
    adjustments(userId: UserId): Effect.Effect<HistoryRecord['adjustments']>;
    /** The last reading at or before this instant. */
    weightBefore(userId: UserId, end: Date): Effect.Effect<number | undefined>;
    day(
      userId: UserId,
      date: string,
      start: Date,
      end: Date,
    ): Effect.Effect<{
      readonly readings: ActivityReading[];
      readonly meals: Meal[];
      readonly hunger: number | undefined;
      readonly fasted: string[];
    }>;
    page(
      userId: UserId,
      options: HistoryOptions,
    ): Effect.Effect<{ readonly meals: Meal[]; readonly nextBefore: string | null }>;
    historyProfile(userId: UserId): Effect.Effect<HistoryProfile | undefined>;
    historyRecord(userId: UserId, dates: readonly string[]): Effect.Effect<HistoryRecord>;
    saveHunger(userId: UserId, date: Date, level: number): Effect.Effect<void>;
    setFasted(userId: UserId, date: Date, mealType: MealType, fasted: boolean): Effect.Effect<void>;
  }
>()('@gloups/server/logging/application/day-records/DayRecords') {}
