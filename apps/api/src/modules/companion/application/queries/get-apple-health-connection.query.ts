import type { AccountOwner } from "@accounts/public";
import type { HealthConnectionView } from "@companion/domain/apple-health-sync";
import { Query } from "@nestjs/cqrs";

export class GetAppleHealthConnectionQuery extends Query<HealthConnectionView> {
  readonly owner: AccountOwner;

  constructor(owner: AccountOwner) {
    super();
    this.owner = owner;
  }
}
