import type { AccountOwner } from "@accounts/public";

export class GetCompanionDayQuery {
  readonly owner: AccountOwner;
  readonly date: string;
  constructor(owner: AccountOwner, date: string) {
    this.owner = owner;
    this.date = date;
  }
}
