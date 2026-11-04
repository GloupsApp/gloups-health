import { ChangeConversationCommand } from "@companion/application/commands/change-conversation.command";
import { BriefProvider } from "@companion/application/ports/brief-provider.port";
import { CompanionWriter } from "@companion/application/ports/companion-writer.port";
import type { CompanionMutation } from "@companion/application/ports/companion-writer.port";
import {
  INFERENCE_LIMITS,
  runInferenceProvider,
} from "@companion/application/run-inference-provider";
import type { ProviderOutcome } from "@companion/application/run-inference-provider";
import { CompanionError } from "@companion/domain/companion-error";
import {
  briefReservationUnits,
  pendingExpired,
} from "@companion/domain/inference-brief";
import type {
  BriefAttempt,
  InferenceLimits,
} from "@companion/domain/inference-brief";
import {
  inferenceWindows,
  projectInferenceContext,
} from "@companion/domain/inference-context";
import {
  conversationLimit,
  currentConversationContext,
  explainFollowUp,
  viewConversation,
} from "@companion/domain/inference-conversation";
import type {
  ConversationChange,
  ConversationView,
} from "@companion/domain/inference-conversation";
import { Inject } from "@nestjs/common";
import { CommandHandler } from "@nestjs/cqrs";
import type { ICommandHandler } from "@nestjs/cqrs";
import { OperationalTelemetry } from "@observability/public";

type Question = Extract<ConversationChange, { kind: "question" }>;

type Control = Exclude<ConversationChange, Question>;

const load = async (
  mutation: CompanionMutation,
  command: ChangeConversationCommand
) => {
  const { briefRequestId, appleHealthEnabled } = command;
  const brief = await mutation.inference.byRequest(briefRequestId);

  if (brief?.operation !== "brief" || brief.state !== "completed") {
    return null;
  }

  const now = new Date();
  const windows = inferenceWindows(brief, appleHealthEnabled);

  const context = await projectInferenceContext(
    brief,
    await mutation.inference.inputs(windows),
    now
  );

  return {
    brief,
    context,
    now,
    snapshot: await mutation.conversation.read(briefRequestId),
  };
};

type Loaded = NonNullable<Awaited<ReturnType<typeof load>>>;

const exchangeFor = (loaded: Loaded, requestId: string) =>
  loaded.snapshot.exchanges.find(
    ({ attempt }) => attempt.requestId === requestId
  );

const activeContext = (loaded: Loaded, change: Question, now: Date) => {
  const { brief, context, snapshot } = loaded;
  const exchange = exchangeFor(loaded, change.requestId);

  return snapshot.generation === change.generation &&
    exchange?.attempt.state === "pending" &&
    !exchange.question.stopped &&
    !pendingExpired(exchange.attempt, now) &&
    currentConversationContext(brief, context, now)
    ? context
    : null;
};

const prepare = async (
  mutation: CompanionMutation,
  command: ChangeConversationCommand,
  change: Question,
  limits: InferenceLimits
): Promise<
  { view: ConversationView; replay?: boolean } | { attempt: BriefAttempt }
> => {
  const loaded = await load(mutation, command);

  if (loaded === null) {
    return { view: { state: "missing" } };
  }

  const { brief, context, now, snapshot } = loaded;
  const view = viewConversation(brief, snapshot, context, now);

  if (view.state !== "ready") {
    return { view };
  }

  if (snapshot.generation !== change.generation) {
    return { view: { ...view, notice: "changed" } };
  }

  const existing = await mutation.inference.byRequest(change.requestId);

  if (existing !== null) {
    if (
      exchangeFor(loaded, change.requestId)?.question.question !==
      change.question
    ) {
      throw new CompanionError("COMMAND_CONFLICT");
    }

    return { replay: true, view };
  }

  if (snapshot.exchanges.length >= conversationLimit) {
    return { view: { ...view, notice: "conversation_limit" } };
  }

  const attempt: BriefAttempt = {
    budgetDay: now.toISOString().slice(0, 10),
    contextRevision: brief.contextRevision,
    createdAt: now,
    date: brief.date,
    operation: "follow_up",
    permissionGeneration: brief.permissionGeneration,
    replacesRequestId: null,
    requestId: change.requestId,
    reservedUnits: briefReservationUnits,
    result: null,
    settledUnits: null,
    state: "pending",
    timeZone: brief.timeZone,
  };

  const outcome = await mutation.inference.reserve(attempt, limits);

  if (outcome !== "reserved") {
    return {
      view: { ...view, notice: outcome === "disabled" ? "paused" : outcome },
    };
  }

  await mutation.conversation.add(
    {
      briefRequestId: brief.requestId,
      question: change.question,
      requestId: change.requestId,
      stopped: false,
    },
    change.generation
  );

  return { attempt };
};

const controlConversation = async (
  mutation: CompanionMutation,
  command: ChangeConversationCommand,
  change: Control
): Promise<{ view: ConversationView; stopped?: boolean }> => {
  const loaded = await load(mutation, command);

  if (loaded === null) {
    return { view: { state: "missing" } };
  }

  const { brief, context, now, snapshot } = loaded;

  if (snapshot.generation !== change.generation) {
    return { view: viewConversation(brief, snapshot, context, now, "changed") };
  }

  switch (change.kind) {
    case "clear": {
      const generation = change.generation + 1;
      await mutation.conversation.clear(brief.requestId, generation);

      return {
        view: viewConversation(
          brief,
          { exchanges: [], generation },
          context,
          now
        ),
      };
    }

    case "stop": {
      const exchange = exchangeFor(loaded, change.requestId);

      if (exchange?.attempt.state !== "pending" || exchange.question.stopped) {
        return { view: viewConversation(brief, snapshot, context, now) };
      }

      await mutation.conversation.stop(brief.requestId, change.requestId);
      const updated = await mutation.conversation.read(brief.requestId);

      return {
        stopped: true,
        view: viewConversation(brief, updated, context, now),
      };
    }

    default: {
      const exhaustive: never = change;

      return exhaustive;
    }
  }
};

const publish = async (
  mutation: CompanionMutation,
  command: ChangeConversationCommand,
  change: Question,
  attempt: BriefAttempt,
  outcome: ProviderOutcome,
  paused: boolean
): Promise<ConversationView> => {
  const loaded = await load(mutation, command);
  const now = new Date();
  const context = loaded === null ? null : activeContext(loaded, change, now);

  const result =
    context !== null &&
    outcome.result !== null &&
    explainFollowUp(context, outcome.result) !== null
      ? outcome.result
      : null;

  const incomplete = context === null ? "retired" : "failed";
  const state = result === null ? incomplete : "completed";

  await mutation.inference.settle(
    attempt.requestId,
    state,
    outcome.units,
    result
  );

  if (loaded === null) {
    return { state: "missing" };
  }

  const snapshot = await mutation.conversation.read(command.briefRequestId);

  return viewConversation(
    loaded.brief,
    snapshot,
    loaded.context,
    now,
    paused ? "paused" : null
  );
};

@CommandHandler(ChangeConversationCommand)
export class ChangeConversationHandler implements ICommandHandler<ChangeConversationCommand> {
  private readonly writer: CompanionWriter;
  private readonly provider: BriefProvider;
  private readonly limits: InferenceLimits;
  private readonly telemetry: OperationalTelemetry;
  private readonly active = new Map<string, AbortController>();

  constructor(
    @Inject(CompanionWriter) writer: CompanionWriter,
    @Inject(BriefProvider) provider: BriefProvider,
    @Inject(INFERENCE_LIMITS) limits: InferenceLimits,
    @Inject(OperationalTelemetry) telemetry: OperationalTelemetry
  ) {
    this.writer = writer;
    this.provider = provider;
    this.limits = limits;
    this.telemetry = telemetry;
  }

  async execute(command: ChangeConversationCommand): Promise<ConversationView> {
    if (!this.limits.enabled) {
      return { state: "disabled" };
    }

    const { owner, change } = command;

    if (change.kind === "question") {
      return this.question(command, change);
    }

    const result = await this.writer.withOwner(owner, (mutation) =>
      controlConversation(mutation, command, change)
    );

    if (change.kind === "stop" && result.stopped) {
      this.active.get(`${owner.accountId}:${change.requestId}`)?.abort();
    }

    return result.view;
  }

  private async question(command: ChangeConversationCommand, change: Question) {
    const { owner } = command;

    const prepared = await this.writer.withOwner(owner, (mutation) =>
      prepare(mutation, command, change, this.limits)
    );

    if ("view" in prepared) {
      if (prepared.replay) {
        this.telemetry.recordInference("replay");
      }

      this.recordOutcome(prepared.view, change.requestId);

      return prepared.view;
    }

    const { attempt } = prepared;
    this.telemetry.reserveInference(attempt.reservedUnits);

    const key = `${owner.accountId}:${attempt.requestId}`;
    const controller = new AbortController();

    try {
      const started = await this.writer.withOwner(owner, async (mutation) => {
        const loaded = await load(mutation, command);

        if (loaded === null || loaded.brief.result === null) {
          return { paused: false, pending: null };
        }

        const context = activeContext(loaded, change, new Date());

        if (context === null) {
          return { paused: false, pending: null };
        }

        if (!(await mutation.inference.running())) {
          return { paused: true, pending: null };
        }

        const {
          brief: { result: brief },
        } = loaded;

        this.active.set(key, controller);

        return {
          paused: false,
          pending: runInferenceProvider(
            (signal) =>
              this.provider.followUp(
                { brief, context, question: change.question },
                signal
              ),
            attempt.reservedUnits,
            controller.signal
          ),
        };
      });

      const outcome = (await started.pending) ?? { result: null, units: 0 };

      const view = await this.writer.withOwner(owner, (mutation) =>
        publish(mutation, command, change, attempt, outcome, started.paused)
      );

      this.telemetry.settleInference(attempt.reservedUnits, outcome.units);
      this.recordOutcome(view, change.requestId);

      return view;
    } finally {
      this.active.delete(key);
    }
  }

  private recordOutcome(view: ConversationView, requestId: string) {
    if (view.state !== "ready") {
      this.telemetry.recordInference(
        view.state === "missing" ? "empty" : view.state
      );

      return;
    }

    if (view.notice === "account_limit" || view.notice === "global_limit") {
      this.telemetry.recordInference(view.notice);

      return;
    }

    if (view.notice === "paused") {
      this.telemetry.recordInference("disabled");

      return;
    }

    const exchange = view.exchanges.find(
      (item) => item.requestId === requestId
    );

    if (exchange !== undefined) {
      this.telemetry.recordInference(
        exchange.state === "answered" ? "ready" : exchange.state
      );
    }
  }
}
