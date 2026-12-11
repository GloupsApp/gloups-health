import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { ProgressSnapshot } from '../domain/progress-report';

/** Where a report's figures are read from. */
export class ProgressRecords extends Context.Service<
  ProgressRecords,
  {
    read(userId: UserId, lookbackDays: number, now: Date): Effect.Effect<ProgressSnapshot>;
  }
>()('@gloups/server/progress/application/progress-records/ProgressRecords') {}
