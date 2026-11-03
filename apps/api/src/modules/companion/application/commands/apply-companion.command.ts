import type { AccountOwner } from "@accounts/public";
import type {
  CompanionCommand,
  CommandResult,
} from "@companion/application/companion-command";
import { Command } from "@nestjs/cqrs";

export class ApplyCompanionCommand extends Command<CommandResult> {
  readonly owner: AccountOwner;
  readonly input: CompanionCommand;
  constructor(owner: AccountOwner, input: CompanionCommand) {
    super();
    this.owner = owner;
    this.input = input;
  }
}
