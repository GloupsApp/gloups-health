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
  HealthDay,
} from "@companion/domain/apple-health-movement";
import { initialSettings } from "@companion/domain/companion";
import type { CompanionSettings, StoredDay } from "@companion/domain/companion";
import { CompanionError } from "@companion/domain/companion-error";
import { viewSharing } from "@companion/domain/companion-sharing";
import type {
  DailyInputs,
  DailyWindow,
  ReadableDailyInputs,
} from "@companion/domain/daily-context";
import type { HistoryInputs } from "@companion/domain/daily-history";
import type { InferenceInputs } from "@companion/domain/inference-context";
import { inferenceWindows } from "@companion/domain/inference-context";
import { summarizeMeals } from "@companion/domain/meal";
import type { Meal } from "@companion/domain/meal";
import { ObservationTime } from "@companion/domain/observation-time";
import { DrizzleAppleHealthStore } from "@companion/persistence/drizzle-apple-health.store";
import { DrizzleCompanionSharingStore } from "@companion/persistence/drizzle-companion-sharing.store";
import { DrizzleConversationStore } from "@companion/persistence/drizzle-conversation.store";
import { DrizzleInferenceBudgetStore } from "@companion/persistence/drizzle-inference-budget.store";
import { IDENTITY_DATABASE } from "@database/public";
import type { Database, DatabaseTransaction } from "@database/public";
import {
  companionCommandReceipt,
  companionDay,
  companionMeal,
  companionPurposeDecision,
  companionSettings,
} from "@database/schema";
import { mealNutritionSchema } from "@gloups/contracts";
import { Injectable } from "@nestjs/common";
import { InjectDrizzle } from "@nestjs/drizzle";
import { and, asc, eq } from "drizzle-orm";

const mealFromRow = (row: typeof companionMeal.$inferSelect): Meal => {
  const meal: Meal = {
    consumedAt: row.consumedAt.toISOString(),
    details: row.details,
    id: row.id,
    name: row.name,
    recordedAt: row.recordedAt.toISOString(),
    revision: row.revision,
    source: "manual",
    timeZone: row.timeZone,
    updatedAt: row.updatedAt.toISOString(),
  };

  return row.nutrition === null
    ? meal
    : { ...meal, nutrition: mealNutritionSchema.parse(row.nutrition) };
};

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
      observationTime: ObservationTime.fromStored({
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

  private static async mealsIn(
    transaction: DatabaseTransaction,
    owner: AccountOwner,
    date: string
  ) {
    const rows = await transaction
      .select()
      .from(companionMeal)
      .where(
        and(
          eq(companionMeal.accountId, owner.accountId),
          eq(companionMeal.date, date)
        )
      )
      .orderBy(asc(companionMeal.consumedAt), asc(companionMeal.id));

    return rows.map(mealFromRow);
  }

  private static async mealDayIn(
    transaction: DatabaseTransaction,
    owner: AccountOwner,
    date: string,
    settings: CompanionSettings
  ) {
    const meals = settings.storage?.granted
      ? await DrizzleCompanionRepository.mealsIn(transaction, owner, date)
      : [];

    return summarizeMeals(date, meals);
  }

  daily(owner: AccountOwner, window: DailyWindow): Promise<DailyInputs> {
    return this.locked(owner, async (transaction) => {
      const settings = await DrizzleCompanionRepository.settingsIn(
        transaction,
        owner
      );

      if (settings.storage?.granted !== true) {
        return {
          kind: "storage_required",
          settingsRevision: settings.revision,
        };
      }

      return DrizzleCompanionRepository.dailyIn(
        transaction,
        owner,
        window,
        settings
      );
    });
  }

  sharingDecision(owner: AccountOwner) {
    return this.locked(owner, (transaction) =>
      new DrizzleCompanionSharingStore(transaction, owner.accountId).decision()
    );
  }

  history(
    owner: AccountOwner,
    windows: readonly DailyWindow[]
  ): Promise<HistoryInputs> {
    return this.locked(owner, async (transaction) => {
      const settings = await DrizzleCompanionRepository.settingsIn(
        transaction,
        owner
      );

      if (settings.storage?.granted !== true) {
        return { kind: "storage_required" };
      }

      return {
        days: await DrizzleCompanionRepository.dailyPeriodIn(
          transaction,
          owner,
          windows,
          settings
        ),
        kind: "readable",
      };
    });
  }

  inferenceInputs(
    owner: AccountOwner,
    windows: readonly DailyWindow[]
  ): Promise<InferenceInputs> {
    return this.locked(owner, (transaction) =>
      DrizzleCompanionRepository.inferenceInputsIn(transaction, owner, windows)
    );
  }

  brief(
    owner: AccountOwner,
    selection: HealthDay,
    windows: readonly DailyWindow[]
  ) {
    return this.locked(owner, async (transaction) => {
      const attempts = new DrizzleInferenceBudgetStore(
        transaction,
        owner.accountId
      );

      const attempt = await attempts.latest(selection);

      if (attempt === null) {
        return null;
      }

      return {
        attempt,
        inputs: await DrizzleCompanionRepository.inferenceInputsIn(
          transaction,
          owner,
          windows
        ),
      };
    });
  }

  private static async inferenceInputsIn(
    transaction: DatabaseTransaction,
    owner: AccountOwner,
    windows: readonly DailyWindow[]
  ): Promise<InferenceInputs> {
    const sharing = new DrizzleCompanionSharingStore(
      transaction,
      owner.accountId
    );

    const permission = viewSharing(await sharing.decision());

    if (permission.state !== "granted") {
      return { state: "permission_required" };
    }

    const settings = await DrizzleCompanionRepository.settingsIn(
      transaction,
      owner
    );

    if (settings.storage?.granted !== true) {
      return { state: "storage_required" };
    }

    return {
      days: await DrizzleCompanionRepository.dailyPeriodIn(
        transaction,
        owner,
        windows,
        settings
      ),
      permissionGeneration: permission.generation,
      state: "allowed",
    };
  }

  private static dailyPeriodIn(
    transaction: DatabaseTransaction,
    owner: AccountOwner,
    windows: readonly DailyWindow[],
    settings: CompanionSettings
  ) {
    return Promise.all(
      windows.map(async (window) => ({
        inputs: await DrizzleCompanionRepository.dailyIn(
          transaction,
          owner,
          window,
          settings
        ),
        window,
      }))
    );
  }

  private static async dailyIn(
    transaction: DatabaseTransaction,
    owner: AccountOwner,
    window: DailyWindow,
    settings: CompanionSettings
  ): Promise<ReadableDailyInputs> {
    const { date } = window.selection;

    const day = await DrizzleCompanionRepository.dayIn(
      transaction,
      owner,
      date
    );

    const meals = await DrizzleCompanionRepository.mealsIn(
      transaction,
      owner,
      date
    );

    if (!window.appleHealthEnabled) {
      return { day, health: null, kind: "readable", meals, settings };
    }

    const store = new DrizzleAppleHealthStore(transaction, owner.accountId);

    const { sleepRecords } = await store.sleep(
      new Date(window.sleepBounds.start),
      new Date(window.sleepBounds.end)
    );

    const { movementRecords, workoutRecords, workoutsTruncated } =
      await store.movement(window.movementBounds, true);

    return {
      day,
      health: {
        movement: movementRecords,
        sleep: sleepRecords,
        workouts: workoutRecords,
        workoutsTruncated,
      },
      kind: "readable",
      meals,
      settings,
    };
  }

  mealDay(owner: AccountOwner, date: string) {
    return this.locked(owner, async (transaction) => {
      const settings = await DrizzleCompanionRepository.settingsIn(
        transaction,
        owner
      );

      return {
        mealDay: await DrizzleCompanionRepository.mealDayIn(
          transaction,
          owner,
          date,
          settings
        ),
        settings,
      };
    });
  }

  command(owner: AccountOwner, requestId: string) {
    return this.locked(owner, async (transaction) => {
      const receipt = await DrizzleCompanionRepository.receiptIn(
        transaction,
        owner,
        requestId
      );

      if (receipt === null) {
        return null;
      }

      const settings = await DrizzleCompanionRepository.settingsIn(
        transaction,
        owner
      );

      if (receipt.kind === "meal") {
        return {
          mealDay: await DrizzleCompanionRepository.mealDayIn(
            transaction,
            owner,
            receipt.date,
            settings
          ),
          receipt,
          settings,
        };
      }

      return {
        day:
          receipt.kind === "settings"
            ? null
            : await DrizzleCompanionRepository.dayIn(
                transaction,
                owner,
                receipt.date
              ),
        receipt,
        settings,
      };
    });
  }

  conversation(
    owner: AccountOwner,
    briefRequestId: string,
    appleHealthEnabled: boolean
  ) {
    return this.locked(owner, async (transaction) => {
      const ledger = new DrizzleInferenceBudgetStore(
        transaction,
        owner.accountId
      );

      const brief = await ledger.byRequest(briefRequestId);

      if (brief?.operation !== "brief" || brief.state !== "completed") {
        return null;
      }

      const store = new DrizzleConversationStore(transaction, owner.accountId);

      const inputs = await DrizzleCompanionRepository.inferenceInputsIn(
        transaction,
        owner,
        inferenceWindows(brief, appleHealthEnabled)
      );

      return { brief, inputs, snapshot: await store.read(briefRequestId) };
    });
  }

  withOwner<T>(
    owner: AccountOwner,
    operation: (mutation: CompanionMutation) => Promise<T>
  ): Promise<T> {
    return this.locked(owner, (transaction) => {
      const store = new DrizzleAppleHealthStore(transaction, owner.accountId);

      const sharing = new DrizzleCompanionSharingStore(
        transaction,
        owner.accountId
      );

      const inference = new DrizzleInferenceBudgetStore(
        transaction,
        owner.accountId
      );

      const conversation = new DrizzleConversationStore(
        transaction,
        owner.accountId
      );

      return operation({
        applyHealthRecords: (records, now) => store.apply(records, now),
        conversation: {
          add: conversation.add.bind(conversation),
          clear: conversation.clear.bind(conversation),
          read: conversation.read.bind(conversation),
          retireContent: conversation.retireContent.bind(conversation),
          stop: conversation.stop.bind(conversation),
        },
        day: (date) =>
          DrizzleCompanionRepository.dayIn(transaction, owner, date),
        healthConnection: () => store.connection(),
        inference: {
          byRequest: inference.byRequest.bind(inference),
          inputs: (windows) =>
            DrizzleCompanionRepository.inferenceInputsIn(
              transaction,
              owner,
              windows
            ),
          latest: inference.latest.bind(inference),
          reserve: inference.reserve.bind(inference),
          running: inference.running.bind(inference),
          settle: inference.settle.bind(inference),
        },
        meal: async (date, id) => {
          const [row] = await transaction
            .select()
            .from(companionMeal)
            .where(
              and(
                eq(companionMeal.accountId, owner.accountId),
                eq(companionMeal.id, id),
                eq(companionMeal.date, date)
              )
            );

          return row ? mealFromRow(row) : null;
        },
        meals: (date) =>
          DrizzleCompanionRepository.mealsIn(transaction, owner, date),
        receipt: (requestId) =>
          DrizzleCompanionRepository.receiptIn(transaction, owner, requestId),
        removeHealthRecords: () => store.remove(),
        removeMeal: async (id) => {
          await transaction
            .delete(companionMeal)
            .where(
              and(
                eq(companionMeal.accountId, owner.accountId),
                eq(companionMeal.id, id)
              )
            );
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
        saveHealthConnection: (next) => store.saveConnection(next),
        saveMeal: async (date, meal) => {
          const values = {
            consumedAt: new Date(meal.consumedAt),
            details: meal.details,
            name: meal.name,
            nutrition: meal.nutrition ?? null,
            revision: meal.revision,
            timeZone: meal.timeZone,
            updatedAt: new Date(meal.updatedAt),
          };

          await transaction
            .insert(companionMeal)
            .values({
              ...values,
              accountId: owner.accountId,
              date,
              id: meal.id,
              recordedAt: new Date(meal.recordedAt),
            })
            .onConflictDoUpdate({
              set: values,
              target: [companionMeal.accountId, companionMeal.id],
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
        saveSharingDecision: (decision) => sharing.save(decision),
        settings: () =>
          DrizzleCompanionRepository.settingsIn(transaction, owner),
        sharingDecision: (requestId) => sharing.decision(requestId),
      });
    });
  }
}
