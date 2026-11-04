import type { AccountOwner } from "@accounts/public";
import type {
  ConversationChange,
  ConversationView,
} from "@companion/domain/inference-conversation";
import { Command } from "@nestjs/cqrs";

export class ChangeConversationCommand extends Command<ConversationView> {
  readonly owner: AccountOwner;
  readonly briefRequestId: string;
  readonly change: ConversationChange;
  readonly appleHealthEnabled: boolean;

  constructor(
    owner: AccountOwner,
    briefRequestId: string,
    change: ConversationChange,
    appleHealthEnabled: boolean
  ) {
    super();
    this.owner = owner;
    this.briefRequestId = briefRequestId;
    this.change = change;
    this.appleHealthEnabled = appleHealthEnabled;
  }
}
