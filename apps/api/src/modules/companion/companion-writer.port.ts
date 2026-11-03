import type { AccountOwner } from "@accounts/public";
import type {
  CheckIn,
  CommandReceipt,
  CompanionSettings,
  ConfiguredSettings,
  StorageDecision,
  StoredDay,
} from "@companion/companion";

export interface CompanionMutation {
  settings: () => Promise<CompanionSettings>;
  day: (date: string) => Promise<StoredDay>;
  saveDay: (day: StoredDay & { checkIn: CheckIn }) => Promise<void>;
  receipt: (requestId: string) => Promise<CommandReceipt | null>;
  saveSettings: (settings: ConfiguredSettings) => Promise<void>;
  saveDecision: (input: {
    revision: number;
    decision: StorageDecision;
  }) => Promise<void>;
  saveReceipt: (receipt: CommandReceipt) => Promise<void>;
}

export abstract class CompanionWriter {
  abstract withOwner<T>(
    owner: AccountOwner,
    operation: (mutation: CompanionMutation) => Promise<T>
  ): Promise<T>;
}
