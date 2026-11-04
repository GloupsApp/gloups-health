import type {
  BriefResult,
  ReadyContext,
} from "@companion/domain/inference-brief";

export abstract class BriefProvider {
  /** Abort must stop waiting for the provider even when the final cost is unknown. */
  abstract generate(
    context: ReadyContext,
    signal: AbortSignal
  ): Promise<{ readonly units: number; readonly result: BriefResult }>;
  abstract followUp(
    input: { brief: BriefResult; context: ReadyContext; question: string },
    signal: AbortSignal
  ): Promise<{ readonly units: number; readonly result: BriefResult }>;
}
