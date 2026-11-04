import { z } from "zod";

import {
  appleHealthDaySchema,
  appleHealthTimeZoneSchema,
} from "./apple-health";

export const inferenceRevisionSchema = z.string().regex(/^[a-f0-9]{64}$/u);

export const inferenceSourceSchema = z.strictObject({
  importedAt: z.iso.datetime().nullable(),
  measurement: z
    .strictObject({
      unit: z.enum(["steps", "kcal", "minutes", "seconds"]),
      value: z.number().nonnegative(),
    })
    .nullable(),
  observedFrom: z.iso.datetime(),
  observedTo: z.iso.datetime().nullable(),
  recordedAt: z.iso.datetime().nullable(),
  reference: z.string().max(48),
  source: z.string().min(1).max(255),
  timeZone: appleHealthTimeZoneSchema.nullable(),
});

export const inferenceFactSchema = z.strictObject({
  basis: z.enum(["observation", "derived"]),
  conflicting: z.boolean(),
  coverage: z.enum(["missing", "partial", "complete"]),
  freshness: z.enum(["fresh", "stale", "unknown", "manual"]),
  kind: z.enum([
    "active_energy",
    "asleep",
    "energy",
    "exercise",
    "in_bed",
    "meal_energy",
    "meals",
    "mood",
    "steps",
    "workouts",
  ]),
  sources: z.array(inferenceSourceSchema).max(4),
  truncated: z.boolean(),
  unit: z.enum([
    "seconds",
    "steps",
    "kcal",
    "minutes",
    "count",
    "rating_out_of_five",
  ]),
  value: z.number().nonnegative().nullable(),
});

export const inferenceContextParamsSchema = appleHealthDaySchema.extend({
  date: z.iso.date().refine((date) => date >= "0001-01-03"),
});

export const inferenceContextSchema = z.discriminatedUnion("state", [
  appleHealthDaySchema.extend({
    state: z.enum(["unavailable", "permission_required", "storage_required"]),
  }),
  appleHealthDaySchema.extend({
    days: z
      .array(
        z.strictObject({
          date: z.iso.date(),
          facts: z.array(inferenceFactSchema).min(4).max(10),
          health: z.enum(["available", "unavailable"]),
          revision: inferenceRevisionSchema,
        })
      )
      .length(3),
    permissionGeneration: z.number().int().positive(),
    revision: inferenceRevisionSchema,
    state: z.literal("ready"),
  }),
]);

export type InferenceContext = z.infer<typeof inferenceContextSchema>;
