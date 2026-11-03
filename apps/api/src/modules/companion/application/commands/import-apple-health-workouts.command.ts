import type { AccountOwner } from "@accounts/public";
import type {
  HealthDay,
  MovementView,
} from "@companion/domain/apple-health-movement";
import type { WorkoutSample } from "@companion/domain/apple-health-workouts";
import { Command } from "@nestjs/cqrs";

interface WorkoutImport extends HealthDay {
  readonly expectedSettingsRevision: number;
  readonly samples: readonly WorkoutSample[];
}

export class ImportAppleHealthWorkoutsCommand extends Command<MovementView> {
  readonly owner: AccountOwner;
  readonly input: WorkoutImport;

  constructor(owner: AccountOwner, input: WorkoutImport) {
    super();
    this.owner = owner;
    this.input = input;
  }
}
