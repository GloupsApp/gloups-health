import type { AccountOwner } from "@accounts/public";
import type { CommandReceipt } from "@companion/application/companion-command";
import type { HealthDay } from "@companion/domain/apple-health-movement";
import type {
  HealthConnection,
  HealthRecords,
} from "@companion/domain/apple-health-sync";
import type {
  CompanionSettings,
  ConfiguredSettings,
  HealthRecordStorageDecision,
  PersistedDay,
  StoredDay,
} from "@companion/domain/companion";
import type { SharingDecision } from "@companion/domain/companion-sharing";
import type { DailyWindow } from "@companion/domain/daily-context";
import type {
  BriefAttempt,
  BriefResult,
  InferenceLimits,
} from "@companion/domain/inference-brief";
import type { InferenceInputs } from "@companion/domain/inference-context";
import type {
  ConversationSnapshot,
  SavedQuestion,
} from "@companion/domain/inference-conversation";
import type { Meal } from "@companion/domain/meal";

export interface CompanionMutation {
  conversation: {
    read: (briefRequestId: string) => Promise<ConversationSnapshot>;
    add: (entry: SavedQuestion, generation: number) => Promise<void>;
    stop: (briefRequestId: string, requestId: string) => Promise<void>;
    clear: (briefRequestId: string, generation: number) => Promise<void>;
    retireContent: (briefRequestId?: string) => Promise<void>;
  };
  inference: {
    inputs: (windows: readonly DailyWindow[]) => Promise<InferenceInputs>;
    running: () => Promise<boolean>;
    byRequest: (requestId: string) => Promise<BriefAttempt | null>;
    latest: (
      selection: HealthDay,
      revision?: string
    ) => Promise<BriefAttempt | null>;
    reserve: (
      attempt: BriefAttempt,
      limits: InferenceLimits
    ) => Promise<"reserved" | "disabled" | "account_limit" | "global_limit">;
    settle: (
      requestId: string,
      state: Exclude<BriefAttempt["state"], "pending">,
      units: number | null,
      result: BriefResult | null
    ) => Promise<BriefAttempt | null>;
  };
  applyHealthRecords: (records: HealthRecords, now: Date) => Promise<void>;
  healthConnection: () => Promise<HealthConnection | null>;
  removeHealthRecords: () => Promise<void>;
  saveHealthConnection: (next: HealthConnection) => Promise<void>;
  settings: () => Promise<CompanionSettings>;
  sharingDecision: (requestId?: string) => Promise<SharingDecision | null>;
  saveSharingDecision: (decision: SharingDecision) => Promise<void>;
  day: (date: string) => Promise<StoredDay>;
  meal: (date: string, id: string) => Promise<Meal | null>;
  meals: (date: string) => Promise<readonly Meal[]>;
  removeMeal: (id: string) => Promise<void>;
  saveMeal: (date: string, meal: Meal) => Promise<void>;
  saveDay: (day: PersistedDay) => Promise<void>;
  receipt: (requestId: string) => Promise<CommandReceipt | null>;
  saveSettings: (settings: ConfiguredSettings) => Promise<void>;
  saveDecision: (input: {
    revision: number;
    decision: HealthRecordStorageDecision;
  }) => Promise<void>;
  saveReceipt: (receipt: CommandReceipt) => Promise<void>;
}

export abstract class CompanionWriter {
  abstract withOwner<T>(
    owner: AccountOwner,
    operation: (mutation: CompanionMutation) => Promise<T>
  ): Promise<T>;
}
