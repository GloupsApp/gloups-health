import type { AccountOwner } from "@accounts/public";
import type {
  BriefRequest,
  BriefView,
} from "@companion/domain/inference-brief";
import { Command } from "@nestjs/cqrs";

export class GenerateBriefCommand extends Command<BriefView> {
  readonly owner: AccountOwner;
  readonly request: BriefRequest;
  readonly appleHealthEnabled: boolean;

  constructor(
    owner: AccountOwner,
    request: BriefRequest,
    appleHealthEnabled: boolean
  ) {
    super();
    this.owner = owner;
    this.request = request;
    this.appleHealthEnabled = appleHealthEnabled;
  }
}
