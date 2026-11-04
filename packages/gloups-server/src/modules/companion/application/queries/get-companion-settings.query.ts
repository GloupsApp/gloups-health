import type { AccountOwner } from "@accounts/public";
import type { CompanionSettings } from "@companion/domain/companion";
import { Query } from "@nestjs/cqrs";

export class GetCompanionSettingsQuery extends Query<CompanionSettings> {
  readonly owner: AccountOwner;
  constructor(owner: AccountOwner) {
    super();
    this.owner = owner;
  }
}
