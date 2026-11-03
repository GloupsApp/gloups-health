import type { AccountOwner } from "@accounts/public";

export class GetCompanionCommandQuery {
  readonly owner: AccountOwner;
  readonly requestId: string;
  constructor(owner: AccountOwner, requestId: string) {
    this.owner = owner;
    this.requestId = requestId;
  }
}
