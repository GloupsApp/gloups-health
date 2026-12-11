import { Array as Arr, Clock, Context, Effect, Layer } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import { WeightNotFound } from '../domain/errors';
import {
  weightsToWrite,
  type DailyActivity,
  type SyncSummary,
  type WeighIn,
  type WeightEntryId,
  type WeightReading,
} from '../domain/health';
import { WeightHistory } from './weight-history';
import { dateAt } from '../../shared/domain/wall-clock';

const DAY_MS = 86_400_000;

export class Health extends Context.Service<
  Health,
  {
    /**
     * Apple only lets HealthKit be read on the device, so the phone pushes a
     * digest and the server never talks to the health store itself.
     */
    sync(
      userId: UserId,
      input: { activity: DailyActivity[]; weights: WeightReading[] },
    ): Effect.Effect<SyncSummary>;
    recordWeight(userId: UserId, kg: number, measuredAt: Date): Effect.Effect<void>;
    history(userId: UserId, days: number): Effect.Effect<WeighIn[]>;
    /** A reading put right is the person's word from then on, so a sync no longer overwrites it. */
    editWeight(userId: UserId, id: WeightEntryId, kg: number): Effect.Effect<WeighIn, WeightNotFound>;
    /**
     * The instant is remembered: a Santé reading, or a typed one the app copied
     * into Santé at the same second, would otherwise come back with the next sync.
     */
    deleteWeight(userId: UserId, id: WeightEntryId): Effect.Effect<void, WeightNotFound>;
  }
>()('@gloups/server/progress/application/health') {
  static readonly layer = Layer.effect(
    Health,
    Effect.gen(function* () {
      const weights = yield* WeightHistory;

      const sync = Effect.fn('Health.sync')(function* (
        userId: UserId,
        input: { activity: DailyActivity[]; weights: WeightReading[] },
      ) {
        return yield* weights.withWeightLock(
          userId,
          Effect.gen(function* () {
            const days = [...new Map(Arr.map(input.activity, (day) => [day.date, day] as const)).values()];
            if (days.length > 0) yield* weights.saveActivity(userId, days);

            let skipped = 0;
            if (input.weights.length > 0) {
              const { stored, deleted } = yield* weights.readingsAt(
                userId,
                Arr.map(input.weights, (reading) => reading.measuredAt),
              );
              const plan = weightsToWrite(input.weights, stored, deleted);
              skipped = plan.skipped;
              if (plan.writes.length > 0) yield* weights.saveSynced(userId, plan.writes);
            }

            yield* weights.refreshProfile(userId);
            return {
              daysWritten: input.activity.length,
              weightsWritten: input.weights.length - skipped,
              weightsSkipped: skipped,
            };
          }),
        );
      });

      const recordWeight = Effect.fn('Health.recordWeight')(function* (
        userId: UserId,
        kg: number,
        measuredAt: Date,
      ) {
        yield* weights.withWeightLock(
          userId,
          weights.saveManual(userId, kg, measuredAt).pipe(Effect.andThen(weights.refreshProfile(userId))),
        );
      });

      const history = Effect.fn('Health.history')(function* (userId: UserId, days: number) {
        const now = yield* Clock.currentTimeMillis;
        return yield* weights.since(userId, dateAt(now - days * DAY_MS));
      });

      const editWeight = Effect.fn('Health.editWeight')(function* (
        userId: UserId,
        id: WeightEntryId,
        kg: number,
      ) {
        return yield* weights.withWeightLock(
          userId,
          Effect.gen(function* () {
            const entry = yield* weights.edit(userId, id, kg);
            if (entry === undefined) return yield* WeightNotFound.make({});
            yield* weights.refreshProfile(userId);
            return entry;
          }),
        );
      });

      const deleteWeight = Effect.fn('Health.deleteWeight')(function* (userId: UserId, id: WeightEntryId) {
        yield* weights.withWeightLock(
          userId,
          Effect.gen(function* () {
            const removed = yield* weights.remove(userId, id);
            if (!removed) return yield* WeightNotFound.make({});
            yield* weights.refreshProfile(userId);
          }),
        );
      });

      return Health.of({ sync, recordWeight, history, editWeight, deleteWeight });
    }),
  );
}
