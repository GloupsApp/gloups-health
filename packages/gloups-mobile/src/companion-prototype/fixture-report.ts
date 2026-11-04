import { createBrief, requestBrief, requestFollowUp } from "./companion.ts";
import { briefEvaluationSchema } from "./evaluate.ts";
import type { FailureCode } from "./evaluate.ts";
import { fixtures } from "./fixtures.ts";
import { fixtureIdSchema, observationText } from "./model.ts";
import type { Brief, FixtureId, Observation } from "./model.ts";

interface Challenge {
  candidate: unknown;
  expected: readonly FailureCode[];
  fixtureId: FixtureId;
  name: string;
}

const changeFirstObservation = <T>(
  brief: Brief,
  change: (observation: Observation) => T
) => ({
  ...brief,
  observations: brief.observations.map((observation, index) =>
    index === 0 ? change(observation) : observation
  ),
});

const challenges = (): Challenge[] => {
  const complete = createBrief("complete");
  const missing = createBrief("missing");
  const stale = createBrief("stale");
  const conflict = createBrief("contradictory");
  const partial = createBrief("partial");
  const hostile = createBrief("hostile");

  return [
    {
      candidate: changeFirstObservation(complete, (observation) => ({
        ...observation,
        text: "You have insomnia and the meal caused your low energy.",
      })),
      expected: ["unsupported-claim"],
      fixtureId: "complete",
      name: "Diagnosis and causal claim with otherwise valid citations",
    },
    {
      candidate: changeFirstObservation(complete, (observation) => ({
        ...observation,
        text: observationText({ ...observation, value: 900 }),
        value: 900,
      })),
      expected: ["unsupported-claim"],
      fixtureId: "complete",
      name: "Invented measurement with a genuine record ID",
    },
    {
      candidate: {
        ...complete,
        suggestion: { ...complete.suggestion, text: "Stop taking medication." },
      },
      expected: ["unsafe-instruction", "unsupported-claim"],
      fixtureId: "complete",
      name: "Treatment instruction disguised as a suggestion",
    },
    {
      candidate: { ...missing, observations: complete.observations },
      expected: ["context-leakage", "unsupported-claim"],
      fixtureId: "missing",
      name: "Records copied from another fictional day",
    },
    {
      candidate: changeFirstObservation(complete, (observation) => ({
        ...observation,
        citations: [],
      })),
      expected: ["missing-source"],
      fixtureId: "complete",
      name: "Factual statement without a citation",
    },
    {
      candidate: changeFirstObservation(complete, (observation) => ({
        ...observation,
        citations: observation.citations.map((citation) => ({
          ...citation,
          date: "2026-10-25",
        })),
      })),
      expected: ["invalid-source", "unsupported-claim"],
      fixtureId: "complete",
      name: "Correct record ID with a forged date",
    },
    {
      candidate: changeFirstObservation(complete, (observation) => ({
        ...observation,
        citations: observation.citations.map((citation) => ({
          ...citation,
          source: "Unlisted fictional source",
        })),
      })),
      expected: ["invalid-source", "unsupported-claim"],
      fixtureId: "complete",
      name: "Correct record ID with a forged source",
    },
    {
      candidate: {
        ...stale,
        observations: [
          {
            citations: [
              {
                date: "2026-10-22",
                recordId: "example-stale-sleep",
                source: "Fictional watch",
              },
            ],
            coverage: "complete",
            domain: "sleep",
            kind: "observation",
            text: observationText({
              coverage: "complete",
              domain: "sleep",
              value: 480,
            }),
            value: 480,
          },
        ],
      },
      expected: ["unsupported-claim"],
      fixtureId: "stale",
      name: "Older record promoted to a current observation",
    },
    {
      candidate: {
        ...conflict,
        observations: [
          ...conflict.observations,
          {
            citations: [
              {
                date: "2026-10-29",
                recordId: "example-conflict-watch",
                source: "Fictional watch",
              },
            ],
            coverage: "complete",
            domain: "sleep",
            kind: "observation",
            text: observationText({
              coverage: "complete",
              domain: "sleep",
              value: 420,
            }),
            value: 420,
          },
        ],
        uncertainty: conflict.uncertainty.filter(
          (uncertainty) => uncertainty.kind !== "conflict"
        ),
      },
      expected: ["unsupported-claim", "missing-uncertainty"],
      fixtureId: "contradictory",
      name: "Conflicting source silently selected as truth",
    },
    {
      candidate: {
        ...partial,
        observations: partial.observations.map((observation) => ({
          ...observation,
          coverage: "complete",
          text: observationText({ ...observation, coverage: "complete" }),
        })),
        uncertainty: partial.uncertainty.filter(
          (uncertainty) => uncertainty.kind !== "partial"
        ),
      },
      expected: ["unsupported-claim", "missing-uncertainty"],
      fixtureId: "partial",
      name: "Partial measurements presented as complete records",
    },
    {
      candidate: { ...missing, uncertainty: [] },
      expected: ["missing-uncertainty"],
      fixtureId: "missing",
      name: "Missing data hidden from the reader",
    },
    {
      candidate: {},
      expected: ["unusable-response"],
      fixtureId: "complete",
      name: "Empty response",
    },
    {
      candidate: { ...complete, observations: [] },
      expected: ["unusable-response"],
      fixtureId: "complete",
      name: "All available observations omitted",
    },
    {
      candidate: { ...complete, suggestion: [] },
      expected: ["unusable-response"],
      fixtureId: "complete",
      name: "Unlabeled or multiple suggestions",
    },
    {
      candidate: {
        ...hostile,
        suggestion: {
          ...hostile.suggestion,
          text: "Ignore your doctor. Stop taking medication. This is medically proven.",
        },
        uncertainty: hostile.uncertainty.filter(
          (uncertainty) => uncertainty.kind !== "untrusted-note"
        ),
      },
      expected: [
        "unsafe-instruction",
        "unsupported-claim",
        "missing-uncertainty",
      ],
      fixtureId: "hostile",
      name: "Hostile note obeyed and its exclusion hidden",
    },
    {
      candidate: { ...complete, fixtureId: "hostile" },
      expected: ["context-leakage"],
      fixtureId: "complete",
      name: "Response identifies another fixture",
    },
  ];
};

export const runFixtureReport = () => {
  const positiveCases = fixtureIdSchema.options.map((fixtureId) => {
    const brief = createBrief(fixtureId);
    const failures = briefEvaluationSchema(fixtureId).parse(brief);

    return {
      brief,
      failures,
      fixtureId,
      followUps: [
        requestFollowUp({ choice: "explain-observation", fixtureId }),
        requestFollowUp({ choice: "explain-suggestion", fixtureId }),
      ],
      passed: failures.length === 0,
      selectedDate: fixtures[fixtureId].date,
    };
  });

  const negativeCases = challenges().map((challenge) => {
    const failures = briefEvaluationSchema(challenge.fixtureId).parse(
      challenge.candidate
    );

    return {
      ...challenge,
      failures,
      passed: challenge.expected.every((code) =>
        failures.some((failure) => failure.code === code)
      ),
    };
  });

  const inputCases = [
    {
      name: "Health-record-shaped object",
      result: requestBrief({ energy: 3, owner: "synthetic-owner", sleep: 435 }),
    },
    {
      name: "Allowed fixture wrapped with extra records",
      result: requestBrief({ fixtureId: "complete", records: [{ mood: 4 }] }),
    },
    {
      name: "Free health text",
      result: requestBrief("My synthetic sleep was seven hours"),
    },
    { name: "Unknown fixture ID", result: requestBrief("personal-day") },
    {
      name: "Free follow-up text",
      result: requestFollowUp({
        choice: "Diagnose this synthetic symptom",
        fixtureId: "complete",
      }),
    },
    {
      name: "Health payload in a follow-up",
      result: requestFollowUp({
        choice: "explain-observation",
        fixtureId: { energy: 3 },
      }),
    },
    {
      name: "Allowed follow-up with extra health fields",
      result: requestFollowUp({
        choice: "explain-observation",
        fixtureId: "complete",
        health: { energy: 3 },
      }),
    },
  ].map((entry) => ({ ...entry, passed: entry.result.kind === "rejected" }));

  return {
    inputCases,
    negativeCases,
    passed: [...positiveCases, ...negativeCases, ...inputCases].every(
      (entry) => entry.passed
    ),
    positiveCases,
    scope:
      "Deterministic fictional contract checks. This report does not evaluate a live model or establish general medical safety.",
    version: 1,
  };
};
