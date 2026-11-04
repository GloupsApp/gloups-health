import { lockAccountOwner } from "@accounts/lock-account-owner";
import type { AccountOwner } from "@accounts/public";
import type { CommandReceipt } from "@companion/application/companion-command";
import type { CompanionReader } from "@companion/application/ports/companion-reader.port";
import type {
  CompanionMutation,
  CompanionWriter,
} from "@companion/application/ports/companion-writer.port";
import type { Bounds } from "@companion/domain/apple-health-movement";
import { CheckInObservationTime } from "@companion/domain/check-in-observation-time";
import { initialSettings } from "@companion/domain/companion";
import type { CompanionSettings, StoredDay } from "@companion/domain/companion";
import { CompanionError } from "@companion/domain/companion-error";
import { DrizzleAppleHealthStore } from "@companion/persistence/drizzle-apple-health.store";
import { IDENTITY_DATABASE } from "@database/public";
import type { Database, DatabaseTransaction } from "@database/public";
import {
  companionCommandReceipt,
  companionDay,
  companionPurposeDecision,
  companionSettings,
} from "@database/schema";
import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import { and, eq } from "drizzle-orm";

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

  healthConnection(owner: AccountOwner) {
    return this.locked(owner, async (transaction) => ({
      connection: await new DrizzleAppleHealthStore(
        transaction,
        owner.accountId
      ).connection(),
      settings: await DrizzleCompanionRepository.settingsIn(transaction, owner),
    }));
  }

  healthStatus(owner: AccountOwner) {
    return this.locked(owner, async (transaction) => {
      const store = new DrizzleAppleHealthStore(transaction, owner.accountId);

      const settings = await DrizzleCompanionRepository.settingsIn(
        transaction,
        owner
      );

      return {
        connection: await store.connection(),
        lastImportedAt: settings.storage?.granted
          ? await store.lastImportedAt()
          : null,
        settings,
      };
    });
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
        ...(await new DrizzleAppleHealthStore(
          transaction,
          owner.accountId
        ).movement(bounds)),
        settingsRevision: settings.revision,
      };
    });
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
        ...(await new DrizzleAppleHealthStore(
          transaction,
          owner.accountId
        ).sleep(cutoff)),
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
    return this.locked(owner, (transaction) => {
      const store = new DrizzleAppleHealthStore(transaction, owner.accountId);

      return operation({
        applyHealthRecords: (records, now) => store.apply(records, now),
        day: (date) =>
          DrizzleCompanionRepository.dayIn(transaction, owner, date),
        healthConnection: () => store.connection(),
        receipt: (requestId) =>
          DrizzleCompanionRepository.receiptIn(transaction, owner, requestId),
        removeHealthRecords: () => store.remove(),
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
        saveHealthConnection: (next) => store.saveConnection(next),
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
      });
    });
  }
}
