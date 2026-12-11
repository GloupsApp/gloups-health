import type { DayPoint } from '@gloups/contracts';
import { Context, DateTime, Effect, Layer } from 'effect';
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
>()('@gloups/server/progress/application/progress-reports/ProgressReports') {
  static readonly layer = Layer.effect(
    ProgressReports,
    Effect.gen(function* () {
      const records = yield* ProgressRecords;

      const get = Effect.fn('ProgressReports.get')(function* (userId: UserId, at?: Date) {
        const now = at ?? (yield* DateTime.nowAsDate);
        const snapshot = yield* records.read(userId, REPORT_LOOKBACK_DAYS, now);
        return progressReport(snapshot, now);
      });

      const days = Effect.fn('ProgressReports.days')(function* (userId: UserId, count: number) {
        const now = yield* DateTime.nowAsDate;
        const snapshot = yield* records.read(userId, count, now);
        return progressDays(snapshot, count, now);
      });

      return ProgressReports.of({ get, days });
    }),
  );
}
