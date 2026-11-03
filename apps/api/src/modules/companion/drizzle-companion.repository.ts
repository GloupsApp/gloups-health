import type { AccountOwner } from "@accounts/public";
import { initialSettings } from "@companion/companion";
import type { CommandReceipt, CompanionSettings } from "@companion/companion";
import { CompanionError } from "@companion/companion-error";
import type { CompanionReader } from "@companion/companion-reader.port";
import type {
  CompanionMutation,
  CompanionWriter,
} from "@companion/companion-writer.port";
import {
  IDENTITY_DATABASE,
  companionCommandReceipt,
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

    return row
      ? {
          digest: row.digest,
          kind: row.kind,
          requestId: row.requestId,
          revision: row.revision,
        }
      : null;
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

  command(owner: AccountOwner, requestId: string) {
    return this.locked(owner, async (transaction) => {
      const receipt = await DrizzleCompanionRepository.receiptIn(
        transaction,
        owner,
        requestId
      );

      return receipt
        ? {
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
        receipt: (requestId) =>
          DrizzleCompanionRepository.receiptIn(transaction, owner, requestId),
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
