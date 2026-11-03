import type { AccountOwner } from "@accounts/public";
import type {
  HealthDay,
  MovementSample,
  MovementView,
} from "@companion/domain/apple-health-movement";
import { Command } from "@nestjs/cqrs";

interface MovementImport extends HealthDay {
  readonly expectedSettingsRevision: number;
  readonly samples: readonly MovementSample[];
}

export class ImportAppleHealthMovementCommand extends Command<MovementView> {
  readonly owner: AccountOwner;
  readonly input: MovementImport;

  constructor(owner: AccountOwner, input: MovementImport) {
    super();
    this.owner = owner;
    this.input = input;
  }
}
