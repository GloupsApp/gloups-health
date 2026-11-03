import type { AccountOwner } from "@accounts/public";
import type { CommandReceipt, CompanionSettings } from "@companion/companion";

export abstract class CompanionReader {
  abstract settings(owner: AccountOwner): Promise<CompanionSettings>;
  abstract command(
    owner: AccountOwner,
    requestId: string
  ): Promise<{ receipt: CommandReceipt; settings: CompanionSettings } | null>;
}
