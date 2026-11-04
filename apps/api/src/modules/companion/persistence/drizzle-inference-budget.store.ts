import type { HealthDay } from "@companion/domain/apple-health-movement";
import type {
  BriefAttempt,
  BriefResult,
  InferenceLimits,
} from "@companion/domain/inference-brief";
import type { DatabaseTransaction } from "@database/public";
import {
  companionInferenceAttempt,
  companionInferenceBudget,
  companionInferenceControl,
} from "@database/schema";
import { briefResultSchema } from "@gloups/contracts";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";

const attempt = companionInferenceAttempt;
const budget = companionInferenceBudget;
const control = companionInferenceControl;

export const restoreInferenceAttempt = (
  row: typeof attempt.$inferSelect | undefined
): BriefAttempt | null =>
  row === undefined
    ? null
    : {
        ...row,
        result:
          row.result === null ? null : briefResultSchema.parse(row.result),
      };

export class DrizzleInferenceBudgetStore {
  private readonly transaction: DatabaseTransaction;
  private readonly accountId: string;

  constructor(transaction: DatabaseTransaction, accountId: string) {
    this.transaction = transaction;
    this.accountId = accountId;
  }

  async running() {
    const [row] = await this.transaction
      .select({ paused: control.paused })
      .from(control)
      .where(eq(control.singleton, true))
      .for("share");

    return row?.paused === false;
  }

  async byRequest(requestId: string) {
    const [row] = await this.transaction
      .select()
      .from(attempt)
      .where(
        and(
          eq(attempt.accountId, this.accountId),
          eq(attempt.requestId, requestId)
        )
      );

    return restoreInferenceAttempt(row);
  }

  async latest(selection: HealthDay, revision?: string) {
    const [row] = await this.transaction
      .select()
      .from(attempt)
      .where(
        and(
          eq(attempt.accountId, this.accountId),
          eq(attempt.operation, "brief"),
          eq(attempt.date, selection.date),
          eq(attempt.timeZone, selection.timeZone),
          revision === undefined
            ? undefined
            : and(
                eq(attempt.contextRevision, revision),
                inArray(attempt.state, ["pending", "completed"])
              )
        )
      )
      .orderBy(desc(attempt.createdAt), desc(attempt.requestId))
      .limit(1);

    return restoreInferenceAttempt(row);
  }

  async reserve(input: BriefAttempt, limits: InferenceLimits) {
    if (!(await this.running())) {
      return "disabled";
    }

    const [account] = await this.transaction
      .select({ requests: count() })
      .from(attempt)
      .where(
        and(
          eq(attempt.accountId, this.accountId),
          eq(attempt.budgetDay, input.budgetDay)
        )
      );

    if ((account?.requests ?? 0) >= limits.perAccount) {
      return "account_limit";
    }

    const [updated] = await this.transaction
      .update(budget)
      .set({
        allocatedUnits: sql`${budget.allocatedUnits} + ${input.reservedUnits}`,
      })
      .where(
        and(
          eq(budget.singleton, true),
          sql`${budget.allocatedUnits} <= ${limits.globalUnits - input.reservedUnits}`
        )
      )
      .returning({ singleton: budget.singleton });

    if (updated === undefined) {
      return "global_limit";
    }

    await this.transaction
      .insert(attempt)
      .values({ ...input, accountId: this.accountId });

    return "reserved";
  }

  async settle(
    requestId: string,
    state: Exclude<BriefAttempt["state"], "pending">,
    settledUnits: number | null,
    result: BriefResult | null
  ) {
    const [row] = await this.transaction
      .update(attempt)
      .set({ result, settledUnits, state })
      .where(
        and(
          eq(attempt.accountId, this.accountId),
          eq(attempt.requestId, requestId),
          eq(attempt.state, "pending")
        )
      )
      .returning();

    if (row !== undefined && settledUnits !== null) {
      await this.transaction
        .update(budget)
        .set({
          allocatedUnits: sql`${budget.allocatedUnits} - ${row.reservedUnits - settledUnits}`,
        })
        .where(eq(budget.singleton, true));
    }

    return restoreInferenceAttempt(row);
  }
}
