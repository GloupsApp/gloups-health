import type { AccountOwner } from "@accounts/public";
import type { HealthDay } from "@companion/domain/apple-health-movement";
import type { BriefView } from "@companion/domain/inference-brief";
import { Query } from "@nestjs/cqrs";

export class GetBriefQuery extends Query<BriefView> {
  readonly owner: AccountOwner;
  readonly selection: HealthDay;
  readonly appleHealthEnabled: boolean;

  constructor(
    owner: AccountOwner,
    selection: HealthDay,
    appleHealthEnabled: boolean
  ) {
    super();
    this.owner = owner;
    this.selection = selection;
    this.appleHealthEnabled = appleHealthEnabled;
  }
}
