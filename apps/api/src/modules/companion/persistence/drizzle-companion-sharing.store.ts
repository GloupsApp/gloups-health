import type { SharingDecision } from "@companion/domain/companion-sharing";
import type { DatabaseTransaction } from "@database/public";
import { companionSharingDecision } from "@database/schema";
import { and, desc, eq } from "drizzle-orm";

export class DrizzleCompanionSharingStore {
  private readonly transaction: DatabaseTransaction;
  private readonly accountId: string;

  constructor(transaction: DatabaseTransaction, accountId: string) {
    this.transaction = transaction;
    this.accountId = accountId;
  }

  async decision(requestId?: string): Promise<SharingDecision | null> {
    const [row] = await this.transaction
      .select({
        decidedAt: companionSharingDecision.decidedAt,
        generation: companionSharingDecision.generation,
        granted: companionSharingDecision.granted,
        policyKey: companionSharingDecision.policyKey,
        requestId: companionSharingDecision.requestId,
      })
      .from(companionSharingDecision)
      .where(
        and(
          eq(companionSharingDecision.accountId, this.accountId),
          requestId === undefined
            ? undefined
            : eq(companionSharingDecision.requestId, requestId)
        )
      )
      .orderBy(desc(companionSharingDecision.generation))
      .limit(1);

    return row === undefined
      ? null
      : { ...row, decidedAt: row.decidedAt.toISOString() };
  }

  async save(decision: SharingDecision) {
    await this.transaction.insert(companionSharingDecision).values({
      ...decision,
      accountId: this.accountId,
      decidedAt: new Date(decision.decidedAt),
    });
  }
}
