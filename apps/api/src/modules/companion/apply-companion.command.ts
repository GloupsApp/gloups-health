import type { AccountOwner } from "@accounts/public";
import type { CompanionCommand } from "@companion/companion";

export class ApplyCompanionCommand {
  readonly owner: AccountOwner;
  readonly input: CompanionCommand;
  constructor(owner: AccountOwner, input: CompanionCommand) {
    this.owner = owner;
    this.input = input;
  }
}
