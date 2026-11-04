import type { AccountOwner } from "@accounts/public";
import type { SharingView } from "@companion/domain/companion-sharing";
import { Query } from "@nestjs/cqrs";

export class GetSharingQuery extends Query<SharingView> {
  readonly owner: AccountOwner;

  constructor(owner: AccountOwner) {
    super();
    this.owner = owner;
  }
}
