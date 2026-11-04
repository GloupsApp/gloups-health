import { GenerateBriefCommand } from "@companion/application/commands/generate-brief.command";
import { BriefProvider } from "@companion/application/ports/brief-provider.port";
import { CompanionWriter } from "@companion/application/ports/companion-writer.port";
import type { CompanionMutation } from "@companion/application/ports/companion-writer.port";
import { CompanionError } from "@companion/domain/companion-error";
import {
  briefReservationUnits,
  explainBrief,
  pendingExpired,
  providerTimeoutMs,
  viewBrief,
} from "@companion/domain/inference-brief";
import type {
  BriefAttempt,
  BriefResult,
  BriefView,
  InferenceLimits,
  ReadyContext,
} from "@companion/domain/inference-brief";
import {
  inferenceWindows,
  projectInferenceContext,
} from "@companion/domain/inference-context";
import type { InferenceContext } from "@companion/domain/inference-context";
import { Inject } from "@nestjs/common";
import { CommandHandler } from "@nestjs/cqrs";
import type { ICommandHandler } from "@nestjs/cqrs";
import { OperationalTelemetry } from "@observability/public";

export const INFERENCE_LIMITS = Symbol("INFERENCE_LIMITS");

type Mutation = CompanionMutation["inference"];

type Preparation =
  | { attempt: BriefAttempt }
  | { view: BriefView; replay: boolean };

interface ProviderOutcome {
  units: number | null;
  result: BriefResult | null;
}

const matches = (
  attempt: BriefAttempt,
  context: InferenceContext
): context is ReadyContext =>
  context.state === "ready" &&
  context.revision === attempt.contextRevision &&
  context.permissionGeneration === attempt.permissionGeneration;

const readContext = async (
  mutation: Mutation,
  command: GenerateBriefCommand
) => {
  const { date, timeZone } = command.request;
  const selection = { date, timeZone };
  const windows = inferenceWindows(selection, command.appleHealthEnabled);

  return projectInferenceContext(
    selection,
    await mutation.inputs(windows),
    new Date()
  );
};

const sameRequest = (
  attempt: BriefAttempt,
  { request }: GenerateBriefCommand
) =>
  attempt.operation === "brief" &&
  attempt.contextRevision === request.contextRevision &&
  attempt.date === request.date &&
  attempt.timeZone === request.timeZone;

const prepare = async (
  mutation: Mutation,
  command: GenerateBriefCommand,
  limits: InferenceLimits
): Promise<Preparation> => {
  const { request } = command;
  const previous = await mutation.byRequest(request.requestId);

  if (previous !== null && !sameRequest(previous, command)) {
    throw new CompanionError("COMMAND_CONFLICT");
  }

  const context = await readContext(mutation, command);
  const now = new Date();

  if (previous !== null) {
    return { replay: true, view: viewBrief(previous, context, now) };
  }

  if (context.state !== "ready") {
    return { replay: false, view: { state: context.state } };
  }

  if (context.revision !== request.contextRevision) {
    return { replay: false, view: { state: "outdated" } };
  }

  const existing = await mutation.latest(request, context.revision);

  if (
    existing !== null &&
    (existing.state === "completed" || !pendingExpired(existing, now))
  ) {
    return { replay: true, view: viewBrief(existing, context, now) };
  }

  const attempt: BriefAttempt = {
    ...request,
    budgetDay: now.toISOString().slice(0, 10),
    createdAt: now,
    operation: "brief",
    permissionGeneration: context.permissionGeneration,
    reservedUnits: briefReservationUnits,
    result: null,
    settledUnits: null,
    state: "pending",
  };

  const outcome = await mutation.reserve(attempt, limits);

  return outcome === "reserved"
    ? { attempt }
    : { replay: false, view: { state: outcome } };
};

const runProvider = async (
  provider: BriefProvider,
  context: ReadyContext
): Promise<ProviderOutcome> => {
  const signal = AbortSignal.timeout(providerTimeoutMs);

  try {
    const output = await provider.generate(context, signal);
    signal.throwIfAborted();

    if (
      !Number.isSafeInteger(output.units) ||
      output.units < 0 ||
      output.units > briefReservationUnits
    ) {
      return { result: null, units: null };
    }

    return { result: output.result, units: output.units };
  } catch {
    return { result: null, units: null };
  }
};

const retireWithoutDispatch = async (
  mutation: Mutation,
  attempt: BriefAttempt,
  state: "retired" | "disabled"
) => {
  await mutation.settle(attempt.requestId, state, 0, null);

  return {
    outcome: { result: null, units: 0 },
    view: {
      requestId: attempt.requestId,
      state: state === "retired" ? ("outdated" as const) : state,
    },
  };
};

const publish = async (
  mutation: Mutation,
  command: GenerateBriefCommand,
  attempt: BriefAttempt,
  outcome: ProviderOutcome
): Promise<BriefView> => {
  const context = await readContext(mutation, command);
  const now = new Date();
  const current = matches(attempt, context) && !pendingExpired(attempt, now);

  const grounded =
    current &&
    outcome.result !== null &&
    explainBrief(context, outcome.result) !== null;

  const incomplete = current ? "failed" : "retired";
  const state = grounded ? "completed" : incomplete;

  const settled = await mutation.settle(
    attempt.requestId,
    state,
    outcome.units,
    grounded ? outcome.result : null
  );

  return settled === null
    ? { state: "outdated" }
    : viewBrief(settled, context, now);
};

@CommandHandler(GenerateBriefCommand)
export class GenerateBriefHandler implements ICommandHandler<GenerateBriefCommand> {
  private readonly writer: CompanionWriter;
  private readonly provider: BriefProvider;
  private readonly limits: InferenceLimits;
  private readonly telemetry: OperationalTelemetry;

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

  async execute(command: GenerateBriefCommand): Promise<BriefView> {
    const view = await this.generate(command);
    this.telemetry.recordInference(view.state);

    return view;
  }

  private async generate(command: GenerateBriefCommand): Promise<BriefView> {
    if (!this.limits.enabled) {
      return { state: "disabled" };
    }

    const { owner } = command;

    const prepared = await this.writer.withOwner(owner, ({ inference }) =>
      prepare(inference, command, this.limits)
    );

    if ("view" in prepared) {
      if (prepared.replay) {
        this.telemetry.recordInference("replay");
      }

      return prepared.view;
    }

    const { attempt } = prepared;
    this.telemetry.reserveInference(attempt.reservedUnits);

    const started = await this.writer.withOwner(
      owner,
      async ({ inference }) => {
        const context = await readContext(inference, command);

        if (!matches(attempt, context) || pendingExpired(attempt, new Date())) {
          return retireWithoutDispatch(inference, attempt, "retired");
        }

        if (!(await inference.running())) {
          return retireWithoutDispatch(inference, attempt, "disabled");
        }

        return { pending: runProvider(this.provider, context) };
      }
    );

    if ("view" in started) {
      this.telemetry.settleInference(
        attempt.reservedUnits,
        started.outcome.units
      );

      return started.view;
    }

    const outcome = await started.pending;

    const view = await this.writer.withOwner(owner, ({ inference }) =>
      publish(inference, command, attempt, outcome)
    );

    this.telemetry.settleInference(attempt.reservedUnits, outcome.units);

    return view;
  }
}
