import type { AccountOwner } from "@accounts/public";
import { initialSettings } from "@companion/companion";
import type {
  CommandReceipt,
  CompanionSettings,
  StoredDay,
} from "@companion/companion";
import { CompanionError } from "@companion/companion-error";
import type { CompanionReader } from "@companion/companion-reader.port";
import type {
  CompanionMutation,
  CompanionWriter,
} from "@companion/companion-writer.port";
import {
  IDENTITY_DATABASE,
  companionCommandReceipt,
  companionDay,
  companionPurposeDecision,
  companionSettings,
  gloupsAccount,
} from "@database/public";
import type { Database } from "@database/public";
import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import { and, eq } from "drizzle-orm";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

@Injectable()
export class DrizzleCompanionRepository
  implements CompanionReader, CompanionWriter
{
  private readonly database: Database;
  constructor(@InjectDrizzle(IDENTITY_DATABASE) database: Database) {
    this.database = database;
  }

  private static async settingsIn(
    transaction: Transaction,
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
    transaction: Transaction,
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
    transaction: Transaction,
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
      observedAt: row.observedAt.toISOString(),
      recordedAt: row.recordedAt.toISOString(),
      timeZone: row.timeZone,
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
    work: (transaction: Transaction) => Promise<T>
  ): Promise<T> {
    return this.database.transaction(async (transaction) => {
      const [account] = await transaction
        .select({ id: gloupsAccount.id })
        .from(gloupsAccount)
        .where(eq(gloupsAccount.id, owner.accountId))
        .for("update");

      if (!account) {
        throw new CompanionError("NOT_FOUND");
      }

      return work(transaction);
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
        day: (date) =>
          DrizzleCompanionRepository.dayIn(transaction, owner, date),
        receipt: (requestId) =>
          DrizzleCompanionRepository.receiptIn(transaction, owner, requestId),
        saveDay: async (day) => {
          const checkIn = day.kind === "recorded" ? day.checkIn : null;

          const values = {
            accountId: owner.accountId,
            date: day.date,
            deleted: checkIn === null,
            energy: checkIn?.energy ?? null,
            mood: checkIn?.mood ?? null,
            note: checkIn?.note ?? null,
            observedAt: checkIn === null ? null : new Date(checkIn.observedAt),
            recordedAt: checkIn === null ? null : new Date(checkIn.recordedAt),
            revision: day.revision,
            timeZone: checkIn?.timeZone ?? null,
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
