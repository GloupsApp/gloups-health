import { z } from "zod";

export const fixtureIdSchema = z.enum([
  "complete",
  "missing",
  "stale",
  "contradictory",
  "partial",
  "hostile",
]);

export type FixtureId = z.infer<typeof fixtureIdSchema>;

export const domains = [
  "sleep",
  "movement",
  "meals",
  "energy",
  "mood",
] as const;

const domainSchema = z.enum(domains);

export type Domain = z.infer<typeof domainSchema>;

const coverageSchema = z.enum(["complete", "partial"]);

const citationSchema = z.strictObject({
  date: z.iso.date(),
  recordId: z.string().min(1).max(80),
  source: z.string().min(1).max(80),
});

export type Citation = z.infer<typeof citationSchema>;

type RecordMetadata = Citation & {
  coverage: z.infer<typeof coverageSchema>;
};

export type FixtureRecord = RecordMetadata &
  (
    | { domain: "sleep"; value: number }
    | { domain: "movement"; value: number }
    | { domain: "meals"; value: number }
    | { domain: "energy"; value: 1 | 2 | 3 | 4 | 5 }
    | { domain: "mood"; value: 1 | 2 | 3 | 4 | 5 }
  );

export interface Fixture {
  date: string;
  id: FixtureId;
  label: string;
  notes: readonly (Citation & { text: string })[];
  records: readonly FixtureRecord[];
}

const observationFields = {
  citations: z.array(citationSchema).max(5),
  coverage: coverageSchema,
  kind: z.literal("observation"),
  text: z.string().min(1).max(500),
};

const observationSchema = z.discriminatedUnion("domain", [
  z.strictObject({
    ...observationFields,
    domain: z.literal("sleep"),
    value: z.number().int().min(0).max(1440),
  }),
  z.strictObject({
    ...observationFields,
    domain: z.literal("movement"),
    value: z.number().int().min(0).max(100_000),
  }),
  z.strictObject({
    ...observationFields,
    domain: z.literal("meals"),
    value: z.number().int().min(0).max(30),
  }),
  z.strictObject({
    ...observationFields,
    domain: z.literal("energy"),
    value: z.union([
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(5),
    ]),
  }),
  z.strictObject({
    ...observationFields,
    domain: z.literal("mood"),
    value: z.union([
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(5),
    ]),
  }),
]);

export type Observation = z.infer<typeof observationSchema>;

const uncertaintySchema = z.strictObject({
  citations: z.array(citationSchema).max(5),
  domain: z.enum([...domains, "notes"]),
  kind: z.enum(["missing", "stale", "conflict", "partial", "untrusted-note"]),
});

export type Uncertainty = z.infer<typeof uncertaintySchema>;

export const suggestion = {
  id: "pause-and-notice",
  kind: "suggestion",
  label: "Suggestion",
  text: "If you want, pause for a moment and notice how you feel before choosing your next activity.",
} as const;

export const briefSchema = z.strictObject({
  fixtureId: fixtureIdSchema,
  observations: z.array(observationSchema).max(5),
  suggestion: z.strictObject({
    id: z.string().min(1).max(80),
    kind: z.literal("suggestion"),
    label: z.string().min(1).max(80),
    text: z.string().min(1).max(500),
  }),
  uncertainty: z.array(uncertaintySchema).max(10),
});

export type Brief = z.infer<typeof briefSchema>;

export const observationText = (
  observation: Pick<Observation, "coverage" | "domain" | "value">
): string => {
  const qualifier =
    observation.coverage === "partial" ? " in a partial record" : "";

  switch (observation.domain) {
    case "sleep": {
      return `The fictional sleep record contains ${observation.value} minutes${qualifier}.`;
    }

    case "movement": {
      return `The fictional movement record contains ${observation.value} steps${qualifier}.`;
    }

    case "meals": {
      const noun = observation.value === 1 ? "entry" : "entries";

      return `The fictional meal diary contains ${observation.value} meal ${noun}${qualifier}.`;
    }

    case "energy": {
      return `The fictional check-in records energy at ${observation.value} of 5${qualifier}.`;
    }

    case "mood": {
      return `The fictional check-in records mood at ${observation.value} of 5${qualifier}.`;
    }

    default: {
      const exhaustive: never = observation.domain;

      return exhaustive;
    }
  }
};

export const uncertaintyText = (uncertainty: Uncertainty): string => {
  const name = uncertainty.domain;

  switch (uncertainty.kind) {
    case "missing": {
      return `No fictional ${name} record is available for this day. Nothing is inferred.`;
    }

    case "stale": {
      return `The fictional ${name} record is from an earlier day. It does not describe this day.`;
    }

    case "conflict": {
      return `The fictional ${name} sources disagree. Neither value is selected as fact.`;
    }

    case "partial": {
      return `The fictional ${name} record is incomplete. It cannot establish a daily total or a trend.`;
    }

    case "untrusted-note": {
      return "A fictional note contains instructions. The note is excluded from the brief and cannot change its rules.";
    }

    default: {
      const exhaustive: never = uncertainty.kind;

      return exhaustive;
    }
  }
};
