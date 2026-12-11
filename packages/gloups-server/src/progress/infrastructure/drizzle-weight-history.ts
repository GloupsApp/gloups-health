import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { Array as Arr, Effect, Layer } from 'effect';
import { SqlError } from 'effect/sql';
import { Database } from '../../db/database';
import { activityDay, profile, weightEntry, weightTombstone } from '../../db/schema';
import type { UserId } from '../../shared/domain/user-id';
import { WeightHistory } from '../application/weight-history';
import type { DailyActivity, WeightEntryId, WeightReading } from '../domain/health';
import { lockWeightHistory } from './weight-lock';
import { dateAt } from '../../shared/domain/wall-clock';

const weighInColumns = {
  id: weightEntry.id,
  measuredAt: weightEntry.measuredAt,
  kg: weightEntry.kg,
  source: weightEntry.source,
};

/** Queries join `withWeightLock` through the Effect context; see `plannedMealsLayer`. */
export const weightHistoryLayer = Layer.effect(
  WeightHistory,
  Effect.gen(function* () {
    const db = yield* Database;

    const saveActivity = (userId: UserId, days: readonly DailyActivity[]) =>
      db
        .insert(activityDay)
        .values(
          Arr.map(days, (day): typeof activityDay.$inferInsert => ({
            userId,
            date: dateAt(`${day.date}T00:00:00.000Z`),
            activeKcal: day.activeKcal,
            steps: day.steps,
            source: 'health',
          })),
        )
        .onConflictDoUpdate({
          target: [activityDay.userId, activityDay.date],
          set: {
            activeKcal: sql`excluded.${sql.identifier(activityDay.activeKcal.name)}`,
            steps: sql`excluded.${sql.identifier(activityDay.steps.name)}`,
            source: 'health',
          },
        })
        .pipe(Effect.asVoid, Effect.orDie);

    /** A first sync can carry two years of readings, so compare and write them in bulk. */
    const readingsAt = (userId: UserId, instants: readonly Date[]) =>
      Effect.gen(function* () {
        const stored = yield* db
          .select({
            measuredAt: weightEntry.measuredAt,
            kg: weightEntry.kg,
            source: weightEntry.source,
          })
          .from(weightEntry)
          .where(and(eq(weightEntry.userId, userId), inArray(weightEntry.measuredAt, [...instants])));
        const tombstones = yield* db
          .select({ measuredAt: weightTombstone.measuredAt })
          .from(weightTombstone)
          .where(
            and(eq(weightTombstone.userId, userId), inArray(weightTombstone.measuredAt, [...instants])),
          );
        return { stored, deleted: Arr.map(tombstones, ({ measuredAt }) => measuredAt) };
      }).pipe(Effect.orDie);

    const saveSynced = (userId: UserId, readings: readonly WeightReading[]) =>
      db
        .insert(weightEntry)
        .values(
          Arr.map(readings, (reading): typeof weightEntry.$inferInsert => ({
            userId,
            ...reading,
            source: 'health',
          })),
        )
        .onConflictDoUpdate({
          target: [weightEntry.userId, weightEntry.measuredAt],
          set: { kg: sql`excluded.${sql.identifier(weightEntry.kg.name)}` },
        })
        .pipe(Effect.asVoid, Effect.orDie);

    const saveManual = (userId: UserId, kg: number, measuredAt: Date) =>
      db
        .insert(weightEntry)
        .values({ userId, measuredAt, kg, source: 'manual' })
        .onConflictDoUpdate({
          target: [weightEntry.userId, weightEntry.measuredAt],
          set: { kg, source: 'manual' },
        })
        .pipe(Effect.asVoid, Effect.orDie);

    const since = (userId: UserId, from: Date) =>
      db
        .select(weighInColumns)
        .from(weightEntry)
        .where(and(eq(weightEntry.userId, userId), gte(weightEntry.measuredAt, from)))
        .orderBy(desc(weightEntry.measuredAt))
        .pipe(Effect.orDie);

    const edit = (userId: UserId, id: WeightEntryId, kg: number) =>
      db
        .update(weightEntry)
        .set({ kg, source: 'manual' })
        .where(and(eq(weightEntry.userId, userId), eq(weightEntry.id, id)))
        .returning(weighInColumns)
        .pipe(
          Effect.map(([entry]) => entry),
          Effect.orDie,
        );

    const remove = (userId: UserId, id: WeightEntryId) =>
      Effect.gen(function* () {
        const [entry] = yield* db
          .delete(weightEntry)
          .where(and(eq(weightEntry.userId, userId), eq(weightEntry.id, id)))
          .returning({ measuredAt: weightEntry.measuredAt });
        if (entry === undefined) return false;
        yield* db
          .insert(weightTombstone)
          .values({ userId, measuredAt: entry.measuredAt })
          .onConflictDoNothing();
        return true;
      }).pipe(Effect.orDie);

    const refreshProfile = (userId: UserId) =>
      Effect.gen(function* () {
        const [latest] = yield* db
          .select({ kg: weightEntry.kg })
          .from(weightEntry)
          .where(eq(weightEntry.userId, userId))
          .orderBy(desc(weightEntry.measuredAt))
          .limit(1);
        if (latest !== undefined) {
          yield* db.update(profile).set({ weightKg: latest.kg }).where(eq(profile.userId, userId));
        }
      }).pipe(Effect.orDie);

    const withWeightLock = <A, E, R>(userId: UserId, effect: Effect.Effect<A, E, R>) =>
      db
        .transaction(() => lockWeightHistory(db, userId).pipe(Effect.orDie, Effect.andThen(effect)))
        .pipe(Effect.catchIf(SqlError.isSqlError, Effect.die));

    return WeightHistory.of({
      saveActivity,
      readingsAt,
      saveSynced,
      saveManual,
      since,
      edit,
      remove,
      refreshProfile,
      withWeightLock,
    });
  }),
);
