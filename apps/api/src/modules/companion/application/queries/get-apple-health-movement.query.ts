import type { AccountOwner } from "@accounts/public";
import type {
  HealthDay,
  MovementView,
} from "@companion/domain/apple-health-movement";
import { Query } from "@nestjs/cqrs";

export class GetAppleHealthMovementQuery extends Query<MovementView> {
  readonly owner: AccountOwner;
  readonly day: HealthDay;

  constructor(owner: AccountOwner, day: HealthDay) {
    super();
    this.owner = owner;
    this.day = day;
  }
}
