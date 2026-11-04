import type { AccountOwner } from "@accounts/public";
import type { HealthDay } from "@companion/domain/apple-health-movement";
import type { DailyContext } from "@companion/domain/daily-context";
import { Query } from "@nestjs/cqrs";

export class GetDailyContextQuery extends Query<DailyContext> {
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
