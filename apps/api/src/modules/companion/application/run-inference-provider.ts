import { providerTimeoutMs } from "@companion/domain/inference-brief";
import type { BriefResult } from "@companion/domain/inference-brief";

export const INFERENCE_LIMITS = Symbol("INFERENCE_LIMITS");

export interface ProviderOutcome {
  units: number | null;
  result: BriefResult | null;
}

export const runInferenceProvider = async (
  invoke: (
    signal: AbortSignal
  ) => Promise<{ units: number; result: BriefResult }>,
  reservation: number,
  stop?: AbortSignal
): Promise<ProviderOutcome> => {
  const timeout = AbortSignal.timeout(providerTimeoutMs);

  const signal =
    stop === undefined ? timeout : AbortSignal.any([timeout, stop]);

  try {
    const output = await invoke(signal);

    if (
      !Number.isSafeInteger(output.units) ||
      output.units < 0 ||
      output.units > reservation
    ) {
      return { result: null, units: null };
    }

    return {
      result: signal.aborted ? null : output.result,
      units: output.units,
    };
  } catch {
    return { result: null, units: null };
  }
};
