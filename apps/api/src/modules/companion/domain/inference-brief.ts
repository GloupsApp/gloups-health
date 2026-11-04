import type { HealthDay } from "@companion/domain/apple-health-movement";
import type { InferenceContext } from "@companion/domain/inference-context";

export type ReadyContext = Extract<InferenceContext, { state: "ready" }>;

type Fact = ReadyContext["days"][number]["facts"][number];

export type BriefResult =
  | { readonly kind: "insufficient" }
  | {
      readonly kind: "observations";
      readonly references: readonly string[];
      readonly action: "record_tomorrow_check_in" | null;
    };

export interface BriefRequest extends HealthDay {
  readonly requestId: string;
  readonly contextRevision: string;
}

export interface InferenceLimits {
  readonly enabled: boolean;
  readonly perAccount: number;
  readonly globalUnits: number;
}

export type InferenceOperation = "brief" | "follow_up" | "weekly_review";

export interface BriefAttempt extends BriefRequest {
  readonly operation: InferenceOperation;
  readonly permissionGeneration: number;
  readonly createdAt: Date;
  readonly budgetDay: string;
  readonly reservedUnits: number;
  readonly replacesRequestId: string | null;
  readonly settledUnits: number | null;
  readonly state: "pending" | "completed" | "failed" | "retired" | "disabled";
  readonly result: BriefResult | null;
}

export const briefReservationUnits = 3;
export const providerTimeoutMs = 8000;
const pendingLeaseMs = 20_000;

export const pendingExpired = (attempt: BriefAttempt, now: Date) =>
  now.getTime() - attempt.createdAt.getTime() >= pendingLeaseMs;

export const briefFacts = (context: ReadyContext) => {
  const selected = context.days.find(({ date }) => date === context.date);

  return (
    selected?.facts.filter(
      ({ value, sources }) => value !== null && sources.length > 0
    ) ?? []
  );
};

const observation = (fact: Fact & { value: number }, date: string) => ({
  basis: fact.basis,
  conflicting: fact.conflicting,
  coverage: fact.coverage,
  date,
  freshness: fact.freshness,
  kind: fact.kind,
  sources: fact.sources,
  truncated: fact.truncated,
  unit: fact.unit,
  value: fact.value,
});

const primaryFacts = ["asleep", "steps", "meals", "energy", "mood"] as const;

export const explainBrief = (context: ReadyContext, result: BriefResult) => {
  if (result.kind === "insufficient") {
    return { state: "insufficient" as const };
  }

  const facts = briefFacts(context);
  const citedKinds = new Set<Fact["kind"]>();
  const observations = [];

  for (const reference of result.references) {
    const fact = facts.find(({ sources }) =>
      sources.some((source) => source.reference === reference)
    );

    if (
      fact === undefined ||
      fact.value === null ||
      citedKinds.has(fact.kind)
    ) {
      return null;
    }

    citedKinds.add(fact.kind);
    observations.push(
      observation({ ...fact, value: fact.value }, context.date)
    );
  }

  if (observations.length === 0 || observations.length > 10) {
    return null;
  }

  return {
    action: result.action,
    missing: primaryFacts.filter(
      (kind) => !facts.some((fact) => fact.kind === kind)
    ),
    observations,
    state: "ready" as const,
  };
};

export const viewBrief = (
  attempt: BriefAttempt,
  context: InferenceContext,
  now: Date
) => {
  const { requestId } = attempt;

  if (context.state !== "ready") {
    return {
      requestId,
      state:
        attempt.state === "completed" ? ("outdated" as const) : context.state,
    };
  }

  if (
    context.revision !== attempt.contextRevision ||
    context.permissionGeneration !== attempt.permissionGeneration ||
    attempt.state === "retired"
  ) {
    return { requestId, state: "outdated" as const };
  }

  if (attempt.state === "pending" && pendingExpired(attempt, now)) {
    return { requestId, state: "interrupted" as const };
  }

  if (attempt.state !== "completed") {
    return { requestId, state: attempt.state };
  }

  const result =
    attempt.result === null ? null : explainBrief(context, attempt.result);

  if (result === null) {
    return { requestId, state: "failed" as const };
  }

  const view = {
    ...result,
    contextRevision: context.revision,
    permissionGeneration: context.permissionGeneration,
    requestId,
  };

  return attempt.replacesRequestId === null
    ? view
    : { ...view, replacesRequestId: attempt.replacesRequestId };
};

export type BriefView =
  | ReturnType<typeof viewBrief>
  | {
      readonly state:
        | "empty"
        | "disabled"
        | "permission_required"
        | "storage_required"
        | "outdated"
        | "account_limit"
        | "global_limit";
    };
