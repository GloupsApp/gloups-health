import type {
  ConversationSnapshot,
  SavedQuestion,
} from "@companion/domain/inference-conversation";
import { restoreInferenceAttempt } from "@companion/persistence/drizzle-inference-budget.store";
import type { DatabaseTransaction } from "@database/public";
import {
  companionConversation as conversation,
  companionConversationQuestion as question,
  companionInferenceAttempt as attempt,
} from "@database/schema";
import { and, asc, eq, inArray } from "drizzle-orm";

export class DrizzleConversationStore {
  private readonly transaction: DatabaseTransaction;
  private readonly accountId: string;

  constructor(transaction: DatabaseTransaction, accountId: string) {
    this.transaction = transaction;
    this.accountId = accountId;
  }

  async read(briefRequestId: string): Promise<ConversationSnapshot> {
    const [row] = await this.transaction
      .select({ generation: conversation.generation })
      .from(conversation)
      .where(
        and(
          eq(conversation.accountId, this.accountId),
          eq(conversation.briefRequestId, briefRequestId)
        )
      );

    if (row === undefined) {
      return { exchanges: [], generation: 0 };
    }

    const rows = await this.transaction
      .select({ attempt, question })
      .from(question)
      .innerJoin(
        attempt,
        and(
          eq(attempt.accountId, question.accountId),
          eq(attempt.requestId, question.requestId)
        )
      )
      .where(this.scope(briefRequestId))
      .orderBy(asc(attempt.createdAt), asc(attempt.requestId));

    return {
      exchanges: rows.flatMap((exchange) => {
        const restored = restoreInferenceAttempt(exchange.attempt);

        return restored === null
          ? []
          : [{ attempt: restored, question: exchange.question }];
      }),
      generation: row.generation,
    };
  }

  async add(entry: SavedQuestion, generation: number) {
    await this.transaction
      .insert(conversation)
      .values({
        accountId: this.accountId,
        briefRequestId: entry.briefRequestId,
        generation,
      })
      .onConflictDoNothing();

    await this.transaction
      .insert(question)
      .values({ ...entry, accountId: this.accountId });
  }

  async stop(briefRequestId: string, requestId: string) {
    await this.transaction
      .update(question)
      .set({ stopped: true })
      .where(
        and(this.scope(briefRequestId), eq(question.requestId, requestId))
      );
  }

  async clear(briefRequestId: string, generation: number) {
    await this.transaction
      .insert(conversation)
      .values({ accountId: this.accountId, briefRequestId, generation })
      .onConflictDoUpdate({
        set: { generation },
        target: [conversation.accountId, conversation.briefRequestId],
      });

    await this.retireContent(briefRequestId);
  }

  async retireContent(briefRequestId?: string) {
    const scope = this.scope(briefRequestId);

    const requests = this.transaction
      .select({ id: question.requestId })
      .from(question)
      .where(scope);

    // In-flight attempts keep their reservation until their provider settles.
    await this.transaction
      .update(attempt)
      .set({ result: null, state: "retired" })
      .where(
        and(
          eq(attempt.accountId, this.accountId),
          eq(attempt.state, "completed"),
          inArray(attempt.requestId, requests)
        )
      );
    await this.transaction.delete(question).where(scope);
  }

  private scope(briefRequestId?: string) {
    return and(
      eq(question.accountId, this.accountId),
      briefRequestId === undefined
        ? undefined
        : eq(question.briefRequestId, briefRequestId)
    );
  }
}
