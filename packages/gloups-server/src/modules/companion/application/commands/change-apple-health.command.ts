import type { AccountOwner } from "@accounts/public";
import type {
  HealthBatch,
  HealthConnectionOperation,
  HealthConnectionView,
} from "@companion/domain/apple-health-sync";
import { Command } from "@nestjs/cqrs";

export type HealthChange =
  | { readonly kind: "connection"; readonly input: HealthConnectionOperation }
  | { readonly kind: "sync"; readonly input: HealthBatch };

export class ChangeAppleHealthCommand extends Command<HealthConnectionView> {
  readonly owner: AccountOwner;
  readonly change: HealthChange;

  constructor(owner: AccountOwner, change: HealthChange) {
    super();
    this.owner = owner;
    this.change = change;
  }
}
