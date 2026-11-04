import {
  explainBrief,
  pendingExpired,
  viewBrief,
} from "@companion/domain/inference-brief";
import type {
  BriefAttempt,
  BriefResult,
  BriefView,
  ReadyContext,
} from "@companion/domain/inference-brief";
import type { InferenceContext } from "@companion/domain/inference-context";

export const conversationLimit = 24;

export type ConversationChange =
  | {
      kind: "question";
      generation: number;
      requestId: string;
      question: string;
    }
  | { kind: "stop"; generation: number; requestId: string }
  | { kind: "clear"; generation: number };

export interface SavedQuestion {
  readonly briefRequestId: string;
  readonly question: string;
  readonly requestId: string;
  readonly stopped: boolean;
}

export interface SavedExchange {
  readonly attempt: BriefAttempt;
  readonly question: SavedQuestion;
}

export interface ConversationSnapshot {
  readonly generation: number;
  readonly exchanges: readonly SavedExchange[];
}

export type ConversationNotice =
  | "account_limit"
  | "global_limit"
  | "paused"
  | "conversation_limit"
  | "changed"
  | null;

type Observation = Extract<
  BriefView,
  { state: "ready" }
>["observations"][number];

type ExchangeView = { requestId: string; question: string } & (
  | { state: "answered"; observations: readonly Observation[] }
  | { state: "pending" | "failed" | "interrupted" | "stopped" | "insufficient" }
);

export interface ConversationBinding {
  readonly briefRequestId: string;
  readonly date: string;
  readonly generation: number;
  readonly timeZone: string;
}

export type ConversationView =
  | { state: "missing" | "disabled" }
  | (ConversationBinding & { state: "outdated" })
  | (ConversationBinding & {
      state: "ready";
      exchanges: readonly ExchangeView[];
      notice: ConversationNotice;
    });

export const currentConversationContext = (
  brief: BriefAttempt,
  context: InferenceContext,
  now: Date
): context is ReadyContext => {
  const view = viewBrief(brief, context, now);

  return view.state === "ready" || view.state === "insufficient";
};

export const explainFollowUp = (context: ReadyContext, result: BriefResult) => {
  if (result.kind === "observations" && result.action !== null) {
    return null;
  }

  return explainBrief(context, result);
};

const viewExchange = (
  { attempt, question }: SavedExchange,
  context: ReadyContext,
  now: Date
): ExchangeView => {
  const binding = {
    question: question.question,
    requestId: question.requestId,
  };

  if (question.stopped) {
    return { ...binding, state: "stopped" };
  }

  if (attempt.state === "retired") {
    return { ...binding, state: "interrupted" };
  }

  if (attempt.state === "pending") {
    return {
      ...binding,
      state: pendingExpired(attempt, now) ? "interrupted" : "pending",
    };
  }

  const answer =
    attempt.result === null ? null : explainFollowUp(context, attempt.result);

  if (answer?.state === "ready") {
    return { ...binding, observations: answer.observations, state: "answered" };
  }

  return {
    ...binding,
    state: answer?.state === "insufficient" ? "insufficient" : "failed",
  };
};

export const viewConversation = (
  brief: BriefAttempt,
  snapshot: ConversationSnapshot,
  context: InferenceContext,
  now: Date,
  notice: ConversationNotice = null
): ConversationView => {
  const binding = {
    briefRequestId: brief.requestId,
    date: brief.date,
    generation: snapshot.generation,
    timeZone: brief.timeZone,
  };

  if (!currentConversationContext(brief, context, now)) {
    return { ...binding, state: "outdated" };
  }

  return {
    ...binding,
    exchanges: snapshot.exchanges.map((exchange) =>
      viewExchange(exchange, context, now)
    ),
    notice,
    state: "ready",
  };
};
