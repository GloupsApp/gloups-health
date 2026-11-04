import { z } from "zod";

const generation = z.number().int().min(0).max(2_147_483_647);
const policyKey = z.string().min(1).max(300);

const policy = z.strictObject({
  categories: z
    .array(
      z.enum([
        "sleep",
        "movement",
        "workouts",
        "meal_records",
        "check_in_ratings",
      ])
    )
    .min(1)
    .max(5),
  key: policyKey,
  processor: z.literal("gloups_synthetic"),
  purpose: z.literal("daily_companion"),
  wordingVersion: z.literal("synthetic-sharing-v1"),
});

export const sharingChangeSchema = z.strictObject({
  expectedGeneration: generation.max(2_147_483_646),
  granted: z.boolean(),
  policyKey,
  requestId: z.uuid(),
});

export const sharingViewSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unavailable") }),
  z.strictObject({
    generation: z.literal(0),
    policy,
    state: z.literal("undecided"),
  }),
  z.strictObject({ generation, policy, state: z.literal("renewal_required") }),
  z.strictObject({
    decidedAt: z.iso.datetime(),
    generation,
    policy,
    state: z.enum(["granted", "declined"]),
  }),
]);

export type SharingChange = z.infer<typeof sharingChangeSchema>;

export type SharingView = z.infer<typeof sharingViewSchema>;
