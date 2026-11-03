import type { AccountOwner } from "@accounts/public";
import type { CommandResult } from "@companion/application/companion-command";
import { Query } from "@nestjs/cqrs";

export class GetCompanionCommandQuery extends Query<CommandResult> {
  readonly owner: AccountOwner;
  readonly requestId: string;
  constructor(owner: AccountOwner, requestId: string) {
    super();
    this.owner = owner;
    this.requestId = requestId;
  }
}
