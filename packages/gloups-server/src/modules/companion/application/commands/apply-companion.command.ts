import type { AccountOwner } from "@accounts/public";
import type { CommandRequest } from "@api/application/command-request";
import type {
  CompanionCommand,
  CommandResult,
} from "@companion/application/companion-command";
import { Command } from "@nestjs/cqrs";

export class ApplyCompanionCommand extends Command<CommandResult> {
  readonly owner: AccountOwner;
  readonly request: CommandRequest<CompanionCommand>;
  constructor(owner: AccountOwner, request: CommandRequest<CompanionCommand>) {
    super();
    this.owner = owner;
    this.request = request;
  }
}
