import { z } from "zod";

import {
  inferenceContextParamsSchema,
  inferenceFactSchema,
  inferenceRevisionSchema,
  inferenceSourceSchema,
} from "./inference-context";

const action = z.literal("record_tomorrow_check_in").nullable();
const identity = { requestId: z.uuid() };

const binding = {
  ...identity,
  contextRevision: inferenceRevisionSchema,
  permissionGeneration: z.number().int().positive(),
  replacesRequestId: z.uuid().optional(),
};

export const briefRequestSchema = inferenceContextParamsSchema.extend({
  ...identity,
  contextRevision: inferenceRevisionSchema,
});

export const briefResultSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("insufficient") }),
  z.strictObject({
    action,
    kind: z.literal("observations"),
    references: z.array(z.string().min(1).max(48)).min(1).max(10),
  }),
]);

export const briefObservationSchema = inferenceFactSchema.extend({
  date: z.iso.date(),
  sources: z.array(inferenceSourceSchema).min(1).max(4),
  value: z.number().nonnegative(),
});

export const briefViewSchema = z.discriminatedUnion("state", [
  z.strictObject({
    requestId: z.uuid().optional(),
    state: z.enum([
      "empty",
      "disabled",
      "permission_required",
      "storage_required",
      "outdated",
      "pending",
      "interrupted",
      "failed",
      "account_limit",
      "global_limit",
    ]),
  }),
  z.strictObject({ ...binding, state: z.literal("insufficient") }),
  z.strictObject({
    ...binding,
    action,
    missing: z
      .array(z.enum(["asleep", "steps", "meals", "energy", "mood"]))
      .max(5),
    observations: z.array(briefObservationSchema).min(1).max(10),
    state: z.literal("ready"),
  }),
]);

export type BriefRequest = z.infer<typeof briefRequestSchema>;

export type BriefView = z.infer<typeof briefViewSchema>;
