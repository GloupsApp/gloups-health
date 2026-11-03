import type { AccountOwner } from "@accounts/public";
import type {
  SleepSample,
  SleepView,
} from "@companion/domain/apple-health-sleep";
import { Command } from "@nestjs/cqrs";

export interface SleepImport {
  readonly expectedSettingsRevision: number;
  readonly samples: readonly SleepSample[];
  readonly timeZone: string;
}

export class ImportAppleHealthSleepCommand extends Command<SleepView> {
  readonly owner: AccountOwner;
  readonly input: SleepImport;

  constructor(owner: AccountOwner, input: SleepImport) {
    super();
    this.owner = owner;
    this.input = input;
  }
}
