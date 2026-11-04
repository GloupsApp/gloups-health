import type { AccountOwner } from "@accounts/public";
import type { ConversationView } from "@companion/domain/inference-conversation";
import { Query } from "@nestjs/cqrs";

export class GetConversationQuery extends Query<ConversationView> {
  readonly owner: AccountOwner;
  readonly briefRequestId: string;
  readonly appleHealthEnabled: boolean;

  constructor(
    owner: AccountOwner,
    briefRequestId: string,
    appleHealthEnabled: boolean
  ) {
    super();
    this.owner = owner;
    this.briefRequestId = briefRequestId;
    this.appleHealthEnabled = appleHealthEnabled;
  }
}
