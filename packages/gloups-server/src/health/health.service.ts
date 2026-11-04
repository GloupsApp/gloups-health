import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { Effect } from 'effect';
import type { Database } from '../db/database';
import { activityDay, profile, weightEntry, weightTombstone } from '../db/schema';
import { NotFoundException } from '../http/errors';
import { lockWeightHistory } from './weight-lock';

export interface DailyActivity {
  date: string;
  activeKcal: number;
  steps: number;
}

export interface WeightReading {
  measuredAt: Date;
  kg: number;
}

const weighInColumns = {
  id: weightEntry.id,
  measuredAt: weightEntry.measuredAt,
  kg: weightEntry.kg,
  source: weightEntry.source,
};

export type WeighIn = Pick<typeof weightEntry.$inferSelect, keyof typeof weighInColumns>;

export interface SyncSummary {
  daysWritten: number;
  weightsWritten: number;
  weightsSkipped: number;
}

export class HealthService {
  constructor(private readonly db: Database) {}

  /**
   * Apple only lets HealthKit be read on the device, so the phone pushes a
   * digest and the server never talks to the health store itself.
   */
  async sync(userId: string, input: { activity: DailyActivity[]; weights: WeightReading[] }): Promise<SyncSummary> {
    return Effect.runPromise(
      this.db.transaction((tx) =>
        Effect.gen(function* () {
          yield* lockWeightHistory(tx, userId);

          const activityByDate = new Map(input.activity.map((day) => [day.date, day]));
          if (activityByDate.size > 0) {
            yield* tx
              .insert(activityDay)
              .values(
                Array.from(activityByDate.values(), (day): typeof activityDay.$inferInsert => ({
                  userId,
                  date: new Date(`${day.date}T00:00:00.000Z`),
                  activeKcal: day.activeKcal,
                  steps: day.steps,
                  source: 'HEALTH',
                })),
              )
              .onConflictDoUpdate({
                target: [activityDay.userId, activityDay.date],
                set: {
                  activeKcal: sql`excluded.${sql.identifier(activityDay.activeKcal.name)}`,
                  steps: sql`excluded.${sql.identifier(activityDay.steps.name)}`,
                  source: 'HEALTH',
                },
              });
          }

          const weightsSkipped = yield* syncWeights(tx, userId, input.weights);
          yield* refreshProfileWeight(tx, userId);
          return {
            daysWritten: input.activity.length,
            weightsWritten: input.weights.length - weightsSkipped,
            weightsSkipped,
          };
        }),
      ),
    );
  }

  async recordWeight(userId: string, kg: number, measuredAt: Date): Promise<void> {
    await Effect.runPromise(
      this.db.transaction((tx) =>
        Effect.gen(function* () {
          yield* lockWeightHistory(tx, userId);
          yield* tx
            .insert(weightEntry)
            .values({ userId, measuredAt, kg, source: 'MANUAL' })
            .onConflictDoUpdate({
              target: [weightEntry.userId, weightEntry.measuredAt],
              set: { kg, source: 'MANUAL' },
            });
          yield* refreshProfileWeight(tx, userId);
        }),
      ),
    );
  }

  async history(userId: string, days: number): Promise<WeighIn[]> {
    const since = new Date(Date.now() - days * 86_400_000);
    return Effect.runPromise(
      this.db
        .select(weighInColumns)
        .from(weightEntry)
        .where(and(eq(weightEntry.userId, userId), gte(weightEntry.measuredAt, since)))
        .orderBy(desc(weightEntry.measuredAt)),
    );
  }

  /** A reading put right is the person's word from then on, so a sync no longer overwrites it. */
  async editWeight(userId: string, id: string, kg: number): Promise<WeighIn> {
    return Effect.runPromise(
      this.db.transaction((tx) =>
        Effect.gen(function* () {
          yield* lockWeightHistory(tx, userId);
          const [entry] = yield* tx
            .update(weightEntry)
            .set({ kg, source: 'MANUAL' })
            .where(and(eq(weightEntry.userId, userId), eq(weightEntry.id, id)))
            .returning(weighInColumns);
          if (!entry) return yield* Effect.fail(new NotFoundException('weight_not_found'));
          yield* refreshProfileWeight(tx, userId);
          return entry;
        }),
      ),
    );
  }

  /**
   * The instant is remembered: a Santé reading, or a typed one the app copied
   * into Santé at the same second, would otherwise come back with the next sync.
   */
  async deleteWeight(userId: string, id: string): Promise<void> {
    await Effect.runPromise(
      this.db.transaction((tx) =>
        Effect.gen(function* () {
          yield* lockWeightHistory(tx, userId);
          const [entry] = yield* tx
            .delete(weightEntry)
            .where(and(eq(weightEntry.userId, userId), eq(weightEntry.id, id)))
            .returning({ measuredAt: weightEntry.measuredAt });
          if (!entry) return yield* Effect.fail(new NotFoundException('weight_not_found'));
          yield* tx.insert(weightTombstone).values({ userId, measuredAt: entry.measuredAt }).onConflictDoNothing();
          yield* refreshProfileWeight(tx, userId);
        }),
      ),
    );
  }
}

/** A first sync can carry two years of readings, so compare and write them in bulk. */
function syncWeights(db: Pick<Database, 'select' | 'insert'>, userId: string, weights: WeightReading[]) {
  return Effect.gen(function* () {
    if (weights.length === 0) return 0;

    const instants = weights.map((reading) => reading.measuredAt);
    const existing = yield* db
      .select({ measuredAt: weightEntry.measuredAt, kg: weightEntry.kg, source: weightEntry.source })
      .from(weightEntry)
      .where(and(eq(weightEntry.userId, userId), inArray(weightEntry.measuredAt, instants)));
    const tombstones = yield* db
      .select({ measuredAt: weightTombstone.measuredAt })
      .from(weightTombstone)
      .where(and(eq(weightTombstone.userId, userId), inArray(weightTombstone.measuredAt, instants)));
    const stored = new Map(existing.map((entry) => [entry.measuredAt.getTime(), entry]));
    const deleted = new Set(tombstones.map((tombstone) => tombstone.measuredAt.getTime()));

    let skipped = 0;
    const writes = new Map<number, WeightReading>();
    for (const reading of weights) {
      const instant = reading.measuredAt.getTime();
      const entry = stored.get(instant);
      if (entry?.source === 'MANUAL' || deleted.has(instant)) {
        skipped += 1;
      } else if (entry ? entry.kg !== reading.kg : !writes.has(instant)) {
        writes.set(instant, reading);
      }
    }

    if (writes.size > 0) {
      yield* db
        .insert(weightEntry)
        .values(
          Array.from(writes.values(), (reading): typeof weightEntry.$inferInsert => ({
            userId,
            ...reading,
            source: 'HEALTH',
          })),
        )
        .onConflictDoUpdate({
          target: [weightEntry.userId, weightEntry.measuredAt],
          set: { kg: sql`excluded.${sql.identifier(weightEntry.kg.name)}` },
        });
    }
    return skipped;
  });
}

/** The budget is computed from the profile, so it has to follow the scale. */
function refreshProfileWeight(db: Pick<Database, 'select' | 'update'>, userId: string) {
  return Effect.gen(function* () {
    const [latest] = yield* db
      .select({ kg: weightEntry.kg })
      .from(weightEntry)
      .where(eq(weightEntry.userId, userId))
      .orderBy(desc(weightEntry.measuredAt))
      .limit(1);
    if (latest) yield* db.update(profile).set({ weightKg: latest.kg }).where(eq(profile.userId, userId));
  });
}
