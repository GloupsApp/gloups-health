import { lockAccountOwner } from "@accounts/lock-account-owner";
import type { AccountOwner } from "@accounts/public";
import type { CommandReceipt } from "@companion/application/companion-command";
import type { CompanionReader } from "@companion/application/ports/companion-reader.port";
import type {
  CompanionMutation,
  CompanionWriter,
} from "@companion/application/ports/companion-writer.port";
import type {
  Bounds,
  MovementSnapshot,
} from "@companion/domain/apple-health-movement";
import type { SleepSnapshot } from "@companion/domain/apple-health-sleep";
import { appleHealthSourceRevision } from "@companion/domain/apple-health-sync";
import type {
  HealthBatch,
  HealthConnection,
} from "@companion/domain/apple-health-sync";
import { CheckInObservationTime } from "@companion/domain/check-in-observation-time";
import { initialSettings } from "@companion/domain/companion";
import type { CompanionSettings, StoredDay } from "@companion/domain/companion";
import { CompanionError } from "@companion/domain/companion-error";
import { IDENTITY_DATABASE } from "@database/public";
import type { Database, DatabaseTransaction } from "@database/public";
import {
  appleHealthConnection,
  appleHealthMovement,
  appleHealthMovementImport,
  appleHealthSleep,
  appleHealthWorkout,
  appleHealthWorkoutImport,
  companionCommandReceipt,
  companionDay,
  companionPurposeDecision,
  companionSettings,
} from "@database/schema";
import {
  appleHealthConnectionSchema,
  appleHealthMovementSampleSchema,
  appleHealthSleepSampleSchema,
  appleHealthWorkoutSampleSchema,
} from "@gloups/contracts";
import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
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

@Injectable()
export class DrizzleCompanionRepository
  implements CompanionReader, CompanionWriter
{
  private readonly database: Database;
  constructor(@InjectDrizzle(IDENTITY_DATABASE) database: Database) {
    this.database = database;
  }

  private static async settingsIn(
    transaction: DatabaseTransaction,
    owner: AccountOwner
  ): Promise<CompanionSettings> {
    const [row] = await transaction
      .select()
      .from(companionSettings)
      .where(eq(companionSettings.accountId, owner.accountId));

    return row
      ? {
          focus: row.focus,
          revision: row.revision,
          storage: {
            decidedAt: row.decidedAt.toISOString(),
            granted: row.storageGranted,
            purpose: "health_record_storage",
            wordingVersion: row.wordingVersion,
          },
        }
      : initialSettings;
  }

  private static async receiptIn(
    transaction: DatabaseTransaction,
    owner: AccountOwner,
    requestId: string
  ): Promise<CommandReceipt | null> {
    const [row] = await transaction
      .select()
      .from(companionCommandReceipt)
      .where(
        and(
          eq(companionCommandReceipt.accountId, owner.accountId),
          eq(companionCommandReceipt.requestId, requestId)
        )
      );

    if (!row) {
      return null;
    }

    const common = {
      digest: row.digest,
      requestId: row.requestId,
      revision: row.revision,
    };

    if (row.kind === "settings") {
      return { ...common, kind: row.kind };
    }

    if (row.date === null) {
      throw new Error("Command target unavailable");
    }

    return { ...common, date: row.date, kind: row.kind };
  }

  private static async dayIn(
    transaction: DatabaseTransaction,
    owner: AccountOwner,
    date: string
  ): Promise<StoredDay> {
    const [row] = await transaction
      .select()
      .from(companionDay)
      .where(
        and(
          eq(companionDay.accountId, owner.accountId),
          eq(companionDay.date, date)
        )
      );

    if (!row) {
      return { date, kind: "unseen", revision: 0 };
    }

    if (row.deleted) {
      return { date: row.date, kind: "removed", revision: row.revision };
    }

    if (
      row.energy === null ||
      row.mood === null ||
      row.observedAt === null ||
      row.recordedAt === null ||
      row.timeZone === null ||
      row.updatedAt === null
    ) {
      throw new Error("Check-in payload unavailable");
    }

    const checkIn = {
      energy: row.energy,
      mood: row.mood,
      observationTime: CheckInObservationTime.fromStored({
        calendarDate: row.date,
        observedAt: row.observedAt,
        timeZone: row.timeZone,
      }),
      recordedAt: row.recordedAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };

    return {
      checkIn: row.note === null ? checkIn : { ...checkIn, note: row.note },
      date: row.date,
      kind: "recorded",
      revision: row.revision,
    };
  }

  private locked<T>(
    owner: AccountOwner,
    work: (transaction: DatabaseTransaction) => Promise<T>
  ): Promise<T> {
    return this.database.transaction(async (transaction) => {
      if (!(await lockAccountOwner(transaction, owner.accountId))) {
        throw new CompanionError("NOT_FOUND");
      }

      return work(transaction);
    });
  }

  private static async healthConnectionIn(
    transaction: DatabaseTransaction,
    owner: AccountOwner
  ) {
    const [row] = await transaction
      .select()
      .from(appleHealthConnection)
      .where(eq(appleHealthConnection.accountId, owner.accountId));

    return row ? appleHealthConnectionSchema.parse(row.payload) : null;
  }

  healthConnection(owner: AccountOwner) {
    return this.locked(owner, async (transaction) => ({
      connection: await DrizzleCompanionRepository.healthConnectionIn(
        transaction,
        owner
      ),
      settings: await DrizzleCompanionRepository.settingsIn(transaction, owner),
    }));
  }

  private static async applyHealthRecords(
    transaction: DatabaseTransaction,
    owner: AccountOwner,
    batch: HealthBatch,
    now: Date
  ) {
    const replaceSince =
      batch.replaceSince === null ? null : new Date(batch.replaceSince);

    const kept = batch.added.map(({ id }) => id);

    if (batch.stream === "sleep") {
      const account = eq(appleHealthSleep.accountId, owner.accountId);

      if (replaceSince !== null) {
        await transaction
          .delete(appleHealthSleep)
          .where(
            and(
              account,
              gt(appleHealthSleep.endsAt, replaceSince),
              notInArray(appleHealthSleep.sampleId, kept)
            )
          );
      }

      if (batch.added.length > 0) {
        await transaction
          .insert(appleHealthSleep)
          .values(
            batch.added.map((sample) => ({
              accountId: owner.accountId,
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

      await transaction
        .delete(appleHealthSleep)
        .where(and(account, inArray(appleHealthSleep.sampleId, batch.removed)));

      return;
    }

    if (batch.stream === "workout") {
      const account = eq(appleHealthWorkout.accountId, owner.accountId);

      if (replaceSince !== null) {
        await transaction
          .delete(appleHealthWorkout)
          .where(
            and(
              account,
              gte(appleHealthWorkout.startsAt, replaceSince),
              notInArray(appleHealthWorkout.sampleId, kept)
            )
          );
      }

      if (batch.added.length > 0) {
        await transaction
          .insert(appleHealthWorkout)
          .values(
            batch.added.map((sample) => ({
              accountId: owner.accountId,
              payload: sample,
              sampleId: sample.id,
              startsAt: new Date(sample.startsAt),
            }))
          )
          .onConflictDoUpdate({
            set: {
              payload: sql`excluded.payload`,
              startsAt: sql`excluded.starts_at`,
            },
            target: [appleHealthWorkout.accountId, appleHealthWorkout.sampleId],
          });
      }

      await transaction
        .delete(appleHealthWorkout)
        .where(
          and(account, inArray(appleHealthWorkout.sampleId, batch.removed))
        );
      await transaction
        .insert(appleHealthWorkoutImport)
        .values({ accountId: owner.accountId, lastImportedAt: now })
        .onConflictDoUpdate({
          set: { lastImportedAt: now },
          target: appleHealthWorkoutImport.accountId,
        });

      return;
    }

    const measurement = and(
      eq(appleHealthMovement.accountId, owner.accountId),
      sql`${appleHealthMovement.payload}->>'kind' = ${batch.stream}`
    );

    if (replaceSince !== null) {
      await transaction
        .delete(appleHealthMovement)
        .where(
          and(
            measurement,
            gt(appleHealthMovement.endsAt, replaceSince),
            notInArray(appleHealthMovement.sampleId, kept)
          )
        );
    }

    if (batch.added.length > 0) {
      await transaction
        .insert(appleHealthMovement)
        .values(
          batch.added.map((sample) => ({
            accountId: owner.accountId,
            endsAt: new Date(sample.endsAt),
            payload: sample,
            sampleId: sample.id,
            startsAt: new Date(sample.startsAt),
          }))
        )
        .onConflictDoUpdate({
          set: {
            endsAt: sql`excluded.ends_at`,
            payload: sql`excluded.payload`,
            startsAt: sql`excluded.starts_at`,
          },
          setWhere: sql`${appleHealthMovement.payload}->>'kind' = ${batch.stream}`,
          target: [appleHealthMovement.accountId, appleHealthMovement.sampleId],
        });
    }

    await transaction
      .delete(appleHealthMovement)
      .where(
        and(measurement, inArray(appleHealthMovement.sampleId, batch.removed))
      );
    await transaction
      .insert(appleHealthMovementImport)
      .values({ accountId: owner.accountId, lastImportedAt: now })
      .onConflictDoUpdate({
        set: { lastImportedAt: now },
        target: appleHealthMovementImport.accountId,
      });
  }

  private static async movementIn(
    transaction: DatabaseTransaction,
    owner: AccountOwner,
    bounds: Bounds
  ): Promise<MovementSnapshot> {
    const [sync] = await transaction
      .select()
      .from(appleHealthMovementImport)
      .where(eq(appleHealthMovementImport.accountId, owner.accountId));

    const rows = await transaction
      .select()
      .from(appleHealthMovement)
      .where(
        and(
          eq(appleHealthMovement.accountId, owner.accountId),
          lt(appleHealthMovement.startsAt, new Date(bounds.end)),
          gt(appleHealthMovement.endsAt, new Date(bounds.start))
        )
      );

    const [workoutSync] = await transaction
      .select()
      .from(appleHealthWorkoutImport)
      .where(eq(appleHealthWorkoutImport.accountId, owner.accountId));

    const workoutRows = await transaction
      .select()
      .from(appleHealthWorkout)
      .where(
        and(
          eq(appleHealthWorkout.accountId, owner.accountId),
          gte(appleHealthWorkout.startsAt, new Date(bounds.start)),
          lt(appleHealthWorkout.startsAt, new Date(bounds.end))
        )
      )
      .orderBy(desc(appleHealthWorkout.startsAt), appleHealthWorkout.sampleId)
      .limit(256);

    const connection = await DrizzleCompanionRepository.healthConnectionIn(
      transaction,
      owner
    );

    return {
      lastImportedAt: sync?.lastImportedAt.toISOString() ?? null,
      samples: rows.map((row) =>
        appleHealthMovementSampleSchema.parse(row.payload)
      ),
      sourceRevision: appleHealthSourceRevision(connection),
      workouts: workoutRows.map((row) =>
        appleHealthWorkoutSampleSchema.parse(row.payload)
      ),
      workoutsImportedAt: workoutSync?.lastImportedAt.toISOString() ?? null,
    };
  }

  movement(owner: AccountOwner, bounds: Bounds) {
    return this.locked(owner, async (transaction) => {
      const settings = await DrizzleCompanionRepository.settingsIn(
        transaction,
        owner
      );

      if (!settings.storage?.granted) {
        return null;
      }

      return {
        ...(await DrizzleCompanionRepository.movementIn(
          transaction,
          owner,
          bounds
        )),
        settingsRevision: settings.revision,
      };
    });
  }

  private static async sleepIn(
    transaction: DatabaseTransaction,
    owner: AccountOwner,
    cutoff: Date
  ): Promise<SleepSnapshot> {
    const rows = await transaction
      .select()
      .from(appleHealthSleep)
      .where(
        and(
          eq(appleHealthSleep.accountId, owner.accountId),
          gt(appleHealthSleep.endsAt, cutoff)
        )
      );

    let importedAt = 0;

    for (const row of rows) {
      importedAt = Math.max(importedAt, row.importedAt.getTime());
    }

    const connection = await DrizzleCompanionRepository.healthConnectionIn(
      transaction,
      owner
    );

    return {
      lastImportedAt:
        importedAt === 0 ? null : new Date(importedAt).toISOString(),
      samples: rows.map((row) =>
        appleHealthSleepSampleSchema.parse(row.payload)
      ),
      sourceRevision: appleHealthSourceRevision(connection),
    };
  }

  sleep(owner: AccountOwner, cutoff: Date) {
    return this.locked(owner, async (transaction) => {
      const settings = await DrizzleCompanionRepository.settingsIn(
        transaction,
        owner
      );

      if (!settings.storage?.granted) {
        return null;
      }

      return {
        ...(await DrizzleCompanionRepository.sleepIn(
          transaction,
          owner,
          cutoff
        )),
        settingsRevision: settings.revision,
      };
    });
  }

  settings(owner: AccountOwner) {
    return this.locked(owner, (transaction) =>
      DrizzleCompanionRepository.settingsIn(transaction, owner)
    );
  }

  day(owner: AccountOwner, date: string) {
    return this.locked(owner, async (transaction) => ({
      day: await DrizzleCompanionRepository.dayIn(transaction, owner, date),
      settings: await DrizzleCompanionRepository.settingsIn(transaction, owner),
    }));
  }

  command(owner: AccountOwner, requestId: string) {
    return this.locked(owner, async (transaction) => {
      const receipt = await DrizzleCompanionRepository.receiptIn(
        transaction,
        owner,
        requestId
      );

      return receipt
        ? {
            day:
              receipt.kind === "settings"
                ? null
                : await DrizzleCompanionRepository.dayIn(
                    transaction,
                    owner,
                    receipt.date
                  ),
            receipt,
            settings: await DrizzleCompanionRepository.settingsIn(
              transaction,
              owner
            ),
          }
        : null;
    });
  }

  withOwner<T>(
    owner: AccountOwner,
    operation: (mutation: CompanionMutation) => Promise<T>
  ): Promise<T> {
    return this.locked(owner, (transaction) =>
      operation({
        applyHealthRecords: (batch, now) =>
          DrizzleCompanionRepository.applyHealthRecords(
            transaction,
            owner,
            batch,
            now
          ),
        day: (date) =>
          DrizzleCompanionRepository.dayIn(transaction, owner, date),
        healthConnection: () =>
          DrizzleCompanionRepository.healthConnectionIn(transaction, owner),
        receipt: (requestId) =>
          DrizzleCompanionRepository.receiptIn(transaction, owner, requestId),
        removeHealthRecords: async () => {
          await transaction
            .delete(appleHealthSleep)
            .where(eq(appleHealthSleep.accountId, owner.accountId));
          await transaction
            .delete(appleHealthMovement)
            .where(eq(appleHealthMovement.accountId, owner.accountId));
          await transaction
            .delete(appleHealthMovementImport)
            .where(eq(appleHealthMovementImport.accountId, owner.accountId));
          await transaction
            .delete(appleHealthWorkout)
            .where(eq(appleHealthWorkout.accountId, owner.accountId));
          await transaction
            .delete(appleHealthWorkoutImport)
            .where(eq(appleHealthWorkoutImport.accountId, owner.accountId));
        },
        saveDay: async (day) => {
          const checkIn = day.kind === "recorded" ? day.checkIn : null;

          const values = {
            accountId: owner.accountId,
            date: day.date,
            deleted: checkIn === null,
            energy: checkIn?.energy ?? null,
            mood: checkIn?.mood ?? null,
            note: checkIn?.note ?? null,
            observedAt:
              checkIn === null
                ? null
                : new Date(checkIn.observationTime.observedAt),
            recordedAt: checkIn === null ? null : new Date(checkIn.recordedAt),
            revision: day.revision,
            timeZone: checkIn?.observationTime.timeZone ?? null,
            updatedAt: checkIn === null ? null : new Date(checkIn.updatedAt),
          };

          await transaction
            .insert(companionDay)
            .values(values)
            .onConflictDoUpdate({
              set: values,
              target: [companionDay.accountId, companionDay.date],
            });
        },
        saveDecision: async ({ decision, revision }) => {
          await transaction.insert(companionPurposeDecision).values({
            accountId: owner.accountId,
            ...decision,
            decidedAt: new Date(decision.decidedAt),
            revision,
          });
        },
        saveHealthConnection: async (next: HealthConnection) => {
          await transaction
            .insert(appleHealthConnection)
            .values({
              accountId: owner.accountId,
              payload: next,
            })
            .onConflictDoUpdate({
              set: { payload: next },
              target: appleHealthConnection.accountId,
            });
        },
        saveReceipt: async (receipt) => {
          await transaction
            .insert(companionCommandReceipt)
            .values({ accountId: owner.accountId, ...receipt });
        },
        saveSettings: async (settings) => {
          const values = {
            accountId: owner.accountId,
            decidedAt: new Date(settings.storage.decidedAt),
            focus: settings.focus,
            revision: settings.revision,
            storageGranted: settings.storage.granted,
            wordingVersion: settings.storage.wordingVersion,
          };

          await transaction
            .insert(companionSettings)
            .values(values)
            .onConflictDoUpdate({
              set: values,
              target: companionSettings.accountId,
            });
        },
        settings: () =>
          DrizzleCompanionRepository.settingsIn(transaction, owner),
      })
    );
  }
}
