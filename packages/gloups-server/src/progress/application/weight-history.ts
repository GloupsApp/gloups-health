import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type {
  DailyActivity,
  StoredWeight,
  WeighIn,
  WeightEntryId,
  WeightReading,
} from '../domain/health';

/** Where activity and weight readings are kept. Run every change inside `withWeightLock`. */
export class WeightHistory extends Context.Service<
  WeightHistory,
  {
    saveActivity(userId: UserId, days: readonly DailyActivity[]): Effect.Effect<void>;
    /** What is already kept at these instants, and which of them were deleted. */
    readingsAt(
      userId: UserId,
      instants: readonly Date[],
    ): Effect.Effect<{ readonly stored: StoredWeight[]; readonly deleted: Date[] }>;
    saveSynced(userId: UserId, readings: readonly WeightReading[]): Effect.Effect<void>;
    saveManual(userId: UserId, kg: number, measuredAt: Date): Effect.Effect<void>;
    since(userId: UserId, since: Date): Effect.Effect<WeighIn[]>;
    /** Answers the reading, or undefined when there is no such reading. */
    edit(userId: UserId, id: WeightEntryId, kg: number): Effect.Effect<WeighIn | undefined>;
    /** Remembers the instant, and answers whether the reading existed. */
    remove(userId: UserId, id: WeightEntryId): Effect.Effect<boolean>;
    /** The budget is computed from the profile, so it has to follow the scale. */
    refreshProfile(userId: UserId): Effect.Effect<void>;
    /** One transaction, alone on this person's weights: a failure undoes all of it. */
    withWeightLock<A, E, R>(userId: UserId, effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R>;
  }
>()('@gloups/server/progress/application/weight-history/WeightHistory') {}
