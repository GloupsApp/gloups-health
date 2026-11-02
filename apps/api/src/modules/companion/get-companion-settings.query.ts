import type { AccountOwner } from "@accounts/public";

export class GetCompanionSettingsQuery {
  readonly owner: AccountOwner;
  constructor(owner: AccountOwner) {
    this.owner = owner;
  }
}
