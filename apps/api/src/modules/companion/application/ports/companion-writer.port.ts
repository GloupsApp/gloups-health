import type { AccountOwner } from "@accounts/public";
import type { CommandReceipt } from "@companion/application/companion-command";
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
import type { Meal } from "@companion/domain/meal";

export interface CompanionMutation {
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
