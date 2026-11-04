import type { BriefProvider } from "@companion/application/ports/brief-provider.port";
import { briefFacts } from "@companion/domain/inference-brief";
import type {
  BriefResult,
  ReadyContext,
} from "@companion/domain/inference-brief";
import { Injectable } from "@nestjs/common";

const evidencePrompts = new Set([
  "explain the brief",
  "show the evidence",
  "what evidence did you use",
  "where did that come from",
  "why did you say that",
]);

const topics = new Map<string, ReturnType<typeof briefFacts>[number]["kind"]>([
  ["energy", "energy"],
  ["meal", "meals"],
  ["meals", "meals"],
  ["mood", "mood"],
  ["sleep", "asleep"],
  ["steps", "steps"],
]);

const topicPrompt =
  /^(?:why did (?:you|the brief) (?:mention|include)|what (?:was|were|is|are)|how (?:many|much)|show(?: me)?|explain|tell me about) (?:(?:my|the) )?(?<topic>energy|meals?|mood|sleep|steps)(?: did i (?:record|take|log))?$/u;

const questionPunctuation = /[.!?]+$/u;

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

  followUp(
    {
      brief,
      context,
      question,
    }: { brief: BriefResult; context: ReadyContext; question: string },
    signal: AbortSignal
  ) {
    signal.throwIfAborted();

    const prompt = question.toLowerCase().replace(questionPunctuation, "");
    const topic = topicPrompt.exec(prompt)?.groups?.["topic"];
    const kind = topic === undefined ? undefined : topics.get(topic);

    const reference =
      kind === undefined
        ? undefined
        : briefFacts(context).find((fact) => fact.kind === kind)?.sources[0]
            ?.reference;

    const related = reference === undefined ? [] : [reference];

    const references =
      evidencePrompts.has(prompt) && brief.kind === "observations"
        ? brief.references
        : related;

    const result: BriefResult =
      references.length === 0
        ? { kind: "insufficient" }
        : { action: null, kind: "observations", references };

    return Promise.resolve({ result, units: this.units });
  }
}
