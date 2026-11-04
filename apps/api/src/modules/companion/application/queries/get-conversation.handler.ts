import { CompanionReader } from "@companion/application/ports/companion-reader.port";
import { GetConversationQuery } from "@companion/application/queries/get-conversation.query";
import { projectInferenceContext } from "@companion/domain/inference-context";
import { viewConversation } from "@companion/domain/inference-conversation";
import type { ConversationView } from "@companion/domain/inference-conversation";
import { Inject } from "@nestjs/common";
import { QueryHandler } from "@nestjs/cqrs";
import type { IQueryHandler } from "@nestjs/cqrs";

@QueryHandler(GetConversationQuery)
export class GetConversationHandler implements IQueryHandler<GetConversationQuery> {
  private readonly reader: CompanionReader;

  constructor(@Inject(CompanionReader) reader: CompanionReader) {
    this.reader = reader;
  }

  async execute({
    owner,
    briefRequestId,
    appleHealthEnabled,
  }: GetConversationQuery): Promise<ConversationView> {
    const stored = await this.reader.conversation(
      owner,
      briefRequestId,
      appleHealthEnabled
    );

    if (stored === null) {
      return { state: "missing" };
    }

    const { brief, inputs, snapshot } = stored;
    const now = new Date();
    const context = await projectInferenceContext(brief, inputs, now);

    return viewConversation(brief, snapshot, context, now);
  }
}
