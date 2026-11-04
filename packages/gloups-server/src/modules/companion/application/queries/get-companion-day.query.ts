import type { AccountOwner } from "@accounts/public";
import type {
  CompanionDay,
  CompanionSettings,
} from "@companion/domain/companion";
import { Query } from "@nestjs/cqrs";

export class GetCompanionDayQuery extends Query<{
  readonly day: CompanionDay;
  readonly settings: CompanionSettings;
}> {
  readonly owner: AccountOwner;
  readonly date: string;
  constructor(owner: AccountOwner, date: string) {
    super();
    this.owner = owner;
    this.date = date;
  }
}
