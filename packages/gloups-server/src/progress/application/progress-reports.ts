import type { DayPoint } from '@gloups/contracts';
import { Clock, Context, Effect, Layer } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import { progressDays, progressReport, REPORT_LOOKBACK_DAYS } from '../domain/progress-report';
import { ProgressRecords } from './progress-records';

export class ProgressReports extends Context.Service<
  ProgressReports,
  {
    get(userId: UserId, now?: Date): Effect.Effect<ReturnType<typeof progressReport>>;
    /** The days alone, for the coach, which asks for any window up to three months. */
    days(userId: UserId, count: number): Effect.Effect<DayPoint[]>;
  }
>()('gloups/progress/ProgressReports') {
  static readonly layer = Layer.effect(
    ProgressReports,
    Effect.gen(function* () {
      const records = yield* ProgressRecords;

      const get = Effect.fn('ProgressReports.get')(function* (userId: UserId, at?: Date) {
        const now = at ?? new Date(yield* Clock.currentTimeMillis);
        return progressReport(yield* records.read(userId, REPORT_LOOKBACK_DAYS, now), now);
      });

      const days = Effect.fn('ProgressReports.days')(function* (userId: UserId, count: number) {
        const now = new Date(yield* Clock.currentTimeMillis);
        return progressDays(yield* records.read(userId, count, now), count, now);
      });

      return ProgressReports.of({ get, days });
    }),
  );
}
