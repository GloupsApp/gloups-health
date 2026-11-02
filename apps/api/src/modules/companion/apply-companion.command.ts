import type { AccountOwner } from "@accounts/public";
import type { SettingsCommand } from "@companion/companion";

export class ApplyCompanionCommand {
  readonly owner: AccountOwner;
  readonly input: SettingsCommand;
  constructor(owner: AccountOwner, input: SettingsCommand) {
    this.owner = owner;
    this.input = input;
  }
}
