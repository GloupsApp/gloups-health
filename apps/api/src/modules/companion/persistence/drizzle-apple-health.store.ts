import type { AccountOwner } from "@accounts/public";
import type {
  Bounds,
  MovementSample,
  MovementSnapshot,
} from "@companion/domain/apple-health-movement";
import type {
  SleepSample,
  SleepSnapshot,
} from "@companion/domain/apple-health-sleep";
import { appleHealthSourceRevision } from "@companion/domain/apple-health-sync";
import type {
  HealthConnection,
  HealthOperation,
  HealthRecords,
} from "@companion/domain/apple-health-sync";
import type { WorkoutSample } from "@companion/domain/apple-health-workouts";
import type { Imported } from "@companion/domain/daily-context";
import type { DatabaseTransaction } from "@database/public";
import {
  appleHealthConnection,
  appleHealthImports,
  appleHealthMovement,
  appleHealthMovementImport,
  appleHealthSleep,
  appleHealthWorkout,
  appleHealthWorkoutImport,
} from "@database/schema";
import {
  appleHealthConnectionSchema,
  appleHealthMovementSampleSchema,
  appleHealthSleepSampleSchema,
  appleHealthWorkoutSampleSchema,
} from "@gloups/contracts";
import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  notInArray,
  sql,
} from "drizzle-orm";

type ImportStream = typeof appleHealthImports.$inferSelect.stream;

export class DrizzleAppleHealthStore {
  private readonly transaction: DatabaseTransaction;
  private readonly accountId: AccountOwner["accountId"];

  constructor(
    transaction: DatabaseTransaction,
    accountId: AccountOwner["accountId"]
  ) {
    this.transaction = transaction;
    this.accountId = accountId;
  }

  async connection(): Promise<HealthConnection | null> {
    const [row] = await this.transaction
      .select()
      .from(appleHealthConnection)
      .where(eq(appleHealthConnection.accountId, this.accountId));

    return row ? appleHealthConnectionSchema.parse(row.payload) : null;
  }

  async apply(records: HealthRecords, now: Date) {
    let stream: ImportStream;
    let imported = records.operation.added.length > 0;

    if (records.stream === "sleep") {
      stream = "sleep";
      await this.applySleep(records.operation, now);
    } else if (records.stream === "workout") {
      stream = "workouts";
      await this.applyWorkout(records.operation, now);
    } else {
      stream = "movement";
      imported = await this.applyMovement(records, now);
    }

    if (imported) {
      await this.transaction
        .insert(appleHealthImports)
        .values({ accountId: this.accountId, importedAt: now, stream })
        .onConflictDoUpdate({
          set: { importedAt: now },
          target: [appleHealthImports.accountId, appleHealthImports.stream],
        });
    }
  }

  private async applySleep(operation: HealthOperation<SleepSample>, now: Date) {
    const account = eq(appleHealthSleep.accountId, this.accountId);

    if (operation.kind === "replace_window") {
      await this.transaction.delete(appleHealthSleep).where(
        and(
          account,
          gt(appleHealthSleep.endsAt, new Date(operation.since)),
          notInArray(
            appleHealthSleep.sampleId,
            operation.added.map(({ id }) => id)
          )
        )
      );
    }

    if (operation.added.length > 0) {
      await this.transaction
        .insert(appleHealthSleep)
        .values(
          operation.added.map((sample) => ({
            accountId: this.accountId,
            endsAt: new Date(sample.endsAt),
            importedAt: now,
            payload: sample,
            sampleId: sample.id,
          }))
        )
        .onConflictDoUpdate({
          set: {
            endsAt: sql`excluded.ends_at`,
            importedAt: now,
            payload: sql`excluded.payload`,
          },
          target: [appleHealthSleep.accountId, appleHealthSleep.sampleId],
        });
    }

    if (operation.kind === "delta" && operation.removed.length > 0) {
      await this.transaction
        .delete(appleHealthSleep)
        .where(
          and(account, inArray(appleHealthSleep.sampleId, operation.removed))
        );
    }
  }

  private async applyWorkout(
    operation: HealthOperation<WorkoutSample>,
    now: Date
  ) {
    const account = eq(appleHealthWorkout.accountId, this.accountId);

    if (operation.kind === "replace_window") {
      await this.transaction.delete(appleHealthWorkout).where(
        and(
          account,
          gte(appleHealthWorkout.startsAt, new Date(operation.since)),
          notInArray(
            appleHealthWorkout.sampleId,
            operation.added.map(({ id }) => id)
          )
        )
      );
    }

    if (operation.added.length > 0) {
      await this.transaction
        .insert(appleHealthWorkout)
        .values(
          operation.added.map((sample) => ({
            accountId: this.accountId,
            importedAt: now,
            payload: sample,
            sampleId: sample.id,
            startsAt: new Date(sample.startsAt),
          }))
        )
        .onConflictDoUpdate({
          set: {
            importedAt: now,
            payload: sql`excluded.payload`,
            startsAt: sql`excluded.starts_at`,
          },
          target: [appleHealthWorkout.accountId, appleHealthWorkout.sampleId],
        });
    }

    if (operation.kind === "delta" && operation.removed.length > 0) {
      await this.transaction
        .delete(appleHealthWorkout)
        .where(
          and(account, inArray(appleHealthWorkout.sampleId, operation.removed))
        );
    }
  }

  private async applyMovement(
    {
      operation,
      stream,
    }: Extract<HealthRecords, { stream: MovementSample["kind"] }>,
    now: Date
  ) {
    const measurement = and(
      eq(appleHealthMovement.accountId, this.accountId),
      sql`${appleHealthMovement.payload}->>'kind' = ${stream}`
    );

    let imported = false;

    if (operation.kind === "replace_window") {
      await this.transaction.delete(appleHealthMovement).where(
        and(
          measurement,
          gt(appleHealthMovement.endsAt, new Date(operation.since)),
          notInArray(
            appleHealthMovement.sampleId,
            operation.added.map(({ id }) => id)
          )
        )
      );
    }

    if (operation.added.length > 0) {
      const result = await this.transaction
        .insert(appleHealthMovement)
        .values(
          operation.added.map((sample) => ({
            accountId: this.accountId,
            endsAt: new Date(sample.endsAt),
            importedAt: now,
            payload: sample,
            sampleId: sample.id,
            startsAt: new Date(sample.startsAt),
          }))
        )
        .onConflictDoUpdate({
          set: {
            endsAt: sql`excluded.ends_at`,
            importedAt: now,
            payload: sql`excluded.payload`,
            startsAt: sql`excluded.starts_at`,
          },
          setWhere: sql`${appleHealthMovement.payload}->>'kind' = ${stream}`,
          target: [appleHealthMovement.accountId, appleHealthMovement.sampleId],
        });

      imported = (result.rowCount ?? 0) > 0;
    }

    if (operation.kind === "delta" && operation.removed.length > 0) {
      await this.transaction
        .delete(appleHealthMovement)
        .where(
          and(
            measurement,
            inArray(appleHealthMovement.sampleId, operation.removed)
          )
        );
    }

    return imported;
  }

  private imports() {
    return this.transaction
      .select({
        importedAt: appleHealthImports.importedAt,
        stream: appleHealthImports.stream,
      })
      .from(appleHealthImports)
      .where(eq(appleHealthImports.accountId, this.accountId))
      .orderBy(desc(appleHealthImports.importedAt));
  }

  async lastImportedAt() {
    const [latest] = await this.imports();

    return latest?.importedAt.toISOString() ?? null;
  }

  async movement(
    bounds: Bounds,
    checkTruncation = false
  ): Promise<
    MovementSnapshot & {
      movementRecords: readonly Imported<MovementSample>[];
      workoutRecords: readonly Imported<WorkoutSample>[];
      workoutsTruncated: boolean;
    }
  > {
    const imports = await this.imports();

    const rows = await this.transaction
      .select()
      .from(appleHealthMovement)
      .where(
        and(
          eq(appleHealthMovement.accountId, this.accountId),
          lt(appleHealthMovement.startsAt, new Date(bounds.end)),
          gt(appleHealthMovement.endsAt, new Date(bounds.start))
        )
      );

    const workoutRows = await this.transaction
      .select()
      .from(appleHealthWorkout)
      .where(
        and(
          eq(appleHealthWorkout.accountId, this.accountId),
          gte(appleHealthWorkout.startsAt, new Date(bounds.start)),
          lt(appleHealthWorkout.startsAt, new Date(bounds.end))
        )
      )
      .orderBy(desc(appleHealthWorkout.startsAt), appleHealthWorkout.sampleId)
      .limit(checkTruncation ? 257 : 256);

    const connection = await this.connection();

    const movementRecords = rows.map((row) => ({
      importedAt: row.importedAt?.toISOString() ?? null,
      sample: appleHealthMovementSampleSchema.parse(row.payload),
    }));

    const workoutRecords = workoutRows.slice(0, 256).map((row) => ({
      importedAt: row.importedAt?.toISOString() ?? null,
      sample: appleHealthWorkoutSampleSchema.parse(row.payload),
    }));

    return {
      lastImportedAt:
        imports
          .find(({ stream }) => stream === "movement")
          ?.importedAt.toISOString() ?? null,
      movementRecords,
      samples: movementRecords.map(({ sample }) => sample),
      sourceRevision: appleHealthSourceRevision(connection),
      workoutRecords,
      workouts: workoutRecords.map(({ sample }) => sample),
      workoutsImportedAt:
        imports
          .find(({ stream }) => stream === "workouts")
          ?.importedAt.toISOString() ?? null,
      workoutsTruncated: workoutRows.length > 256,
    };
  }

  async sleep(
    cutoff: Date,
    end?: Date
  ): Promise<
    SleepSnapshot & {
      sleepRecords: readonly Imported<SleepSample>[];
    }
  > {
    const rows = await this.transaction
      .select()
      .from(appleHealthSleep)
      .where(
        and(
          eq(appleHealthSleep.accountId, this.accountId),
          gt(appleHealthSleep.endsAt, cutoff),
          end === undefined ? undefined : lt(appleHealthSleep.endsAt, end)
        )
      );

    let importedAt = 0;

    for (const row of rows) {
      importedAt = Math.max(importedAt, row.importedAt.getTime());
    }

    const connection = await this.connection();

    const sleepRecords = rows.map((row) => ({
      importedAt: row.importedAt.toISOString(),
      sample: appleHealthSleepSampleSchema.parse(row.payload),
    }));

    return {
      lastImportedAt:
        importedAt === 0 ? null : new Date(importedAt).toISOString(),
      samples: sleepRecords.map(({ sample }) => sample),
      sleepRecords,
      sourceRevision: appleHealthSourceRevision(connection),
    };
  }

  async remove() {
    await this.transaction
      .delete(appleHealthSleep)
      .where(eq(appleHealthSleep.accountId, this.accountId));
    await this.transaction
      .delete(appleHealthMovement)
      .where(eq(appleHealthMovement.accountId, this.accountId));
    await this.transaction
      .delete(appleHealthMovementImport)
      .where(eq(appleHealthMovementImport.accountId, this.accountId));
    await this.transaction
      .delete(appleHealthWorkout)
      .where(eq(appleHealthWorkout.accountId, this.accountId));
    await this.transaction
      .delete(appleHealthWorkoutImport)
      .where(eq(appleHealthWorkoutImport.accountId, this.accountId));

    await this.transaction
      .delete(appleHealthImports)
      .where(eq(appleHealthImports.accountId, this.accountId));
  }

  async saveConnection(next: HealthConnection) {
    await this.transaction
      .insert(appleHealthConnection)
      .values({
        accountId: this.accountId,
        payload: next,
      })
      .onConflictDoUpdate({
        set: { payload: next },
        target: appleHealthConnection.accountId,
      });
  }
}
