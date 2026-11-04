import {
  appleHealthAnchorSchema,
  appleHealthMovementSamplesSchema,
  appleHealthSleepSamplesSchema,
  appleHealthWorkoutSamplesSchema,
} from "@gloups/shared/contracts";
import type { AppleHealthBatch } from "@gloups/shared/contracts";
import { z } from "zod";

export type HealthStream = AppleHealthBatch["stream"];

const changes = z.discriminatedUnion("state", [
  z.object({ state: z.literal("expired") }),
  z.object({
    added: z.array(z.unknown()),
    anchor: appleHealthAnchorSchema,
    hasMore: z.boolean(),
    removed: z.array(z.uuid()).max(4096),
    state: z.literal("changes"),
  }),
]);

export type AppleHealthNativePage = z.input<typeof changes>;

type NativeSamples = Extract<
  AppleHealthNativePage,
  { state: "changes" }
>["added"];

type MovementSample = z.output<typeof appleHealthMovementSamplesSchema>[number];

interface ReplacementRecords<Stream extends HealthStream, Sample> {
  added: [Sample, ...Sample[]];
  stream: Stream;
}

const movementSamples = <Stream extends MovementSample["kind"]>(
  stream: Stream
) =>
  appleHealthMovementSamplesSchema.refine(
    (samples): samples is Extract<MovementSample, { kind: Stream }>[] =>
      samples.every((sample) => sample.kind === stream)
  );

const streamDecoder = <Stream extends HealthStream, Sample>(
  stream: Stream,
  schema: z.ZodType<Sample[]>
) => ({
  delta: (value: NativeSamples) => ({ added: schema.parse(value), stream }),
  replacement: (value: NativeSamples) => {
    const [first, ...rest] = schema.parse(value);

    if (first === undefined) {
      throw new Error("Apple Health recovery did not return readable records");
    }

    return { added: [first, ...rest], stream } satisfies ReplacementRecords<
      Stream,
      Sample
    >;
  },
});

const records = {
  active_energy: streamDecoder(
    "active_energy",
    movementSamples("active_energy")
  ),
  exercise: streamDecoder("exercise", movementSamples("exercise")),
  sleep: streamDecoder("sleep", appleHealthSleepSamplesSchema),
  steps: streamDecoder("steps", movementSamples("steps")),
  workout: streamDecoder("workout", appleHealthWorkoutSamplesSchema),
};

export const decodeHealthDelta = (
  stream: HealthStream,
  value: AppleHealthNativePage
) => {
  const page = changes.parse(value);

  if (page.state === "expired") {
    return page;
  }

  return {
    ...records[stream].delta(page.added),
    anchor: page.anchor,
    hasMore: page.hasMore,
    removed: page.removed,
    state: "delta" as const,
  };
};

export const decodeHealthReplacement = (
  stream: HealthStream,
  value: AppleHealthNativePage
) => {
  const page = changes.parse(value);

  if (page.state === "expired" || page.hasMore) {
    throw new Error("Apple Health recovery did not return a complete snapshot");
  }

  return {
    ...records[stream].replacement(page.added),
    anchor: page.anchor,
    state: "replacement" as const,
  };
};
