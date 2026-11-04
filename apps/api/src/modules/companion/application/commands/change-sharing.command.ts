import type { AccountOwner } from "@accounts/public";
import type {
  SharingChange,
  SharingView,
} from "@companion/domain/companion-sharing";
import { Command } from "@nestjs/cqrs";

export class ChangeSharingCommand extends Command<SharingView> {
  readonly owner: AccountOwner;
  readonly change: SharingChange;

  constructor(owner: AccountOwner, change: SharingChange) {
    super();
    this.owner = owner;
    this.change = change;
  }
}
