import type { AccountOwner } from "@accounts/public";
import type { SleepView } from "@companion/domain/apple-health-sleep";
import { Query } from "@nestjs/cqrs";

export class GetAppleHealthSleepQuery extends Query<SleepView> {
  readonly owner: AccountOwner;
  readonly timeZone: string;

  constructor(owner: AccountOwner, timeZone: string) {
    super();
    this.owner = owner;
    this.timeZone = timeZone;
  }
}
