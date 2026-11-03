import type { AccountOwner } from "@accounts/public";
import type { CommandReceipt } from "@companion/companion-command";
import type { CompanionSettings, StoredDay } from "@companion/domain/companion";

export interface CompanionCommandSnapshot {
  readonly receipt: CommandReceipt;
  readonly settings: CompanionSettings;
  readonly day: StoredDay | null;
}

export abstract class CompanionReader {
  abstract settings(owner: AccountOwner): Promise<CompanionSettings>;
  abstract day(
    owner: AccountOwner,
    date: string
  ): Promise<{ settings: CompanionSettings; day: StoredDay }>;
  abstract command(
    owner: AccountOwner,
    requestId: string
  ): Promise<CompanionCommandSnapshot | null>;
}
