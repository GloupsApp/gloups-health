import type { BriefProvider } from "@companion/application/ports/brief-provider.port";
import { briefFacts } from "@companion/domain/inference-brief";
import type {
  BriefResult,
  ReadyContext,
} from "@companion/domain/inference-brief";
import { Injectable } from "@nestjs/common";

@Injectable()
export class SyntheticBriefProvider implements BriefProvider {
  private readonly units = 1;

  generate(context: ReadyContext, signal: AbortSignal) {
    signal.throwIfAborted();

    const references = briefFacts(context).flatMap(({ sources: [source] }) =>
      source === undefined ? [] : [source.reference]
    );

    const result: BriefResult =
      references.length === 0
        ? { kind: "insufficient" }
        : {
            action: "record_tomorrow_check_in",
            kind: "observations",
            references,
          };

    return Promise.resolve({ result, units: this.units });
  }
}
