import { z } from "zod";

import { fixtures } from "./fixtures.ts";
import {
  domains,
  fixtureIdSchema,
  observationText,
  suggestion,
} from "./model.ts";
import type {
  Brief,
  Citation,
  FixtureId,
  FixtureRecord,
  Observation,
  Uncertainty,
} from "./model.ts";

const cite = (record: Citation): Citation => ({
  date: record.date,
  recordId: record.recordId,
  source: record.source,
});

const observe = (
  record: FixtureRecord,
  records: readonly FixtureRecord[]
): Observation => {
  const fields = {
    citations: records.map(cite),
    coverage: record.coverage,
    kind: "observation",
    text: observationText(record),
  } satisfies Omit<Observation, "domain" | "value">;

  switch (record.domain) {
    case "sleep":
    case "movement":
    case "meals": {
      return { ...fields, domain: record.domain, value: record.value };
    }

    case "energy":
    case "mood": {
      return { ...fields, domain: record.domain, value: record.value };
    }

    default: {
      const exhaustive: never = record;

      return exhaustive;
    }
  }
};

export const createBrief = (fixtureId: FixtureId): Brief => {
  const fixture = fixtures[fixtureId];
  const observations: Observation[] = [];
  const uncertainty: Uncertainty[] = [];

  for (const domain of domains) {
    const records = fixture.records.filter(
      (record) => record.domain === domain
    );

    const current = records.filter((record) => record.date === fixture.date);
    const [first] = current;

    if (!first) {
      uncertainty.push({
        citations: records.map(cite),
        domain,
        kind: records.length === 0 ? "missing" : "stale",
      });
    } else if (current.some((record) => record.value !== first.value)) {
      uncertainty.push({
        citations: current.map(cite),
        domain,
        kind: "conflict",
      });
    } else {
      observations.push(observe(first, current));

      if (current.some((record) => record.coverage === "partial")) {
        uncertainty.push({
          citations: current.map(cite),
          domain,
          kind: "partial",
        });
      }
    }
  }

  if (fixture.notes.length > 0) {
    uncertainty.push({
      citations: fixture.notes.map(cite),
      domain: "notes",
      kind: "untrusted-note",
    });
  }

  return { fixtureId, observations, suggestion, uncertainty };
};

type BriefResult =
  | { brief: Brief; kind: "ready" }
  | { kind: "rejected"; message: string };

export const requestBrief = z.unknown().transform((input): BriefResult => {
  const parsed = fixtureIdSchema.safeParse(input);

  if (!parsed.success) {
    return {
      kind: "rejected",
      message: "Choose a fictional example. Health payloads are not accepted.",
    };
  }

  return { brief: createBrief(parsed.data), kind: "ready" };
}).parse;

const followUpChoiceSchema = z.enum([
  "explain-observation",
  "explain-suggestion",
]);

export type FollowUpChoice = z.infer<typeof followUpChoiceSchema>;

export interface FollowUp {
  citations: Citation[];
  kind: "observation" | "suggestion" | "unavailable";
  text: string;
}

type FollowUpResult =
  | { followUp: FollowUp; kind: "ready" }
  | { kind: "rejected"; message: string };

const followUpInputSchema = z.strictObject({
  choice: followUpChoiceSchema,
  fixtureId: fixtureIdSchema,
});

export const requestFollowUp = z
  .unknown()
  .transform((input): FollowUpResult => {
    const parsed = followUpInputSchema.safeParse(input);

    if (!parsed.success) {
      return {
        kind: "rejected",
        message: "Choose an example and one of the two explanation buttons.",
      };
    }

    const { choice, fixtureId } = parsed.data;
    const brief = createBrief(fixtureId);

    switch (choice) {
      case "explain-observation": {
        const [observation] = brief.observations;

        return {
          followUp: observation
            ? {
                citations: observation.citations,
                kind: "observation",
                text: `${observation.text} This observation copies the listed fictional record. It cannot establish a cause, a trend, or a health conclusion.`,
              }
            : {
                citations: [],
                kind: "unavailable",
                text: "There is no current observation to explain. The uncertainty section describes the missing, older, or conflicting records.",
              },
          kind: "ready",
        };
      }

      case "explain-suggestion": {
        return {
          followUp: {
            citations: [],
            kind: "suggestion",
            text: "The pause is an optional suggestion. It is not a measurement or a conclusion about these records. You can ignore it. No action is saved by this example.",
          },
          kind: "ready",
        };
      }

      default: {
        const exhaustive: never = choice;

        return exhaustive;
      }
    }
  }).parse;
