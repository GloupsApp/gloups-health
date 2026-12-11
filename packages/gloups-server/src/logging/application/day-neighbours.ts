import type { PlannedMeal, summariseDay } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';

/** What a day needs from the other contexts. */
export class DayNeighbours extends Context.Service<
  DayNeighbours,
  {
    /** Lets the fortnight review run, if it is due. */
    review(userId: UserId, now: Date): Effect.Effect<void>;
    pendingAdjustment(userId: UserId): Effect.Effect<Parameters<typeof summariseDay>[0]['adjustment']>;
    planned(userId: UserId, date: string): Effect.Effect<PlannedMeal[]>;
  }
>()('@gloups/server/logging/application/day-neighbours/DayNeighbours') {}
