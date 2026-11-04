import type { AccountOwner } from "@accounts/public";
import type {
  DailyHistory,
  HistorySelection,
} from "@companion/domain/daily-history";
import { Query } from "@nestjs/cqrs";

export class GetDailyHistoryQuery extends Query<DailyHistory> {
  readonly owner: AccountOwner;
  readonly selection: HistorySelection;
  readonly appleHealthEnabled: boolean;

  constructor(
    owner: AccountOwner,
    selection: HistorySelection,
    appleHealthEnabled: boolean
  ) {
    super();
    this.owner = owner;
    this.selection = selection;
    this.appleHealthEnabled = appleHealthEnabled;
  }
}
