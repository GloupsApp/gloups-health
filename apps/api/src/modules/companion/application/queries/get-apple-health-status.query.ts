import type { AccountOwner } from "@accounts/public";
import type { HealthStatusView } from "@companion/domain/apple-health-sync";
import { Query } from "@nestjs/cqrs";

export class GetAppleHealthStatusQuery extends Query<HealthStatusView> {
  readonly owner: AccountOwner;

  constructor(owner: AccountOwner) {
    super();
    this.owner = owner;
  }
}
