import { z } from "zod";

import {
  appleHealthMovementSampleSchema,
  appleHealthSleepNightSchema,
  appleHealthSleepSampleSchema,
  appleHealthWorkoutSampleSchema,
} from "./apple-health";

const coverage = z.enum(["missing", "partial", "complete"]);

const freshness = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unknown") }),
  z.strictObject({ importedAt: z.iso.datetime(), state: z.literal("fresh") }),
  z.strictObject({ importedAt: z.iso.datetime(), state: z.literal("stale") }),
]);

const movement = z.strictObject({
  coverage,
  evidence: z.array(
    z.strictObject({
      conflict: z.boolean(),
      creditedMilliseconds: z.number().nonnegative(),
      importedAt: z.iso.datetime().nullable(),
      sample: appleHealthMovementSampleSchema,
    })
  ),
  freshness,
  value: z.number().nonnegative().nullable(),
});

export const dailyHealthSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unavailable") }),
  z.strictObject({
    movement: z.strictObject({
      activeEnergy: movement,
      exercise: movement,
      steps: movement,
    }),
    sleep: z.strictObject({
      conflicting: z.boolean(),
      coverage,
      evidence: z.array(
        z.strictObject({
          contributed: z.boolean(),
          importedAt: z.iso.datetime().nullable(),
          sample: appleHealthSleepSampleSchema,
        })
      ),
      freshness,
      night: appleHealthSleepNightSchema.nullable(),
    }),
    state: z.literal("available"),
    workouts: z.strictObject({
      coverage,
      freshness,
      records: z
        .array(
          z.strictObject({
            importedAt: z.iso.datetime().nullable(),
            sample: appleHealthWorkoutSampleSchema,
          })
        )
        .max(256),
      truncated: z.boolean(),
    }),
  }),
]);

const comparison = z.strictObject({
  conflicting: z.boolean(),
  coverage,
  freshness: z.enum(["unknown", "fresh", "stale"]),
  value: z.number().nonnegative().nullable(),
});

export const dailyHealthComparisonSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unavailable") }),
  z.strictObject({
    asleepSeconds: comparison,
    state: z.literal("available"),
    steps: comparison,
  }),
]);
