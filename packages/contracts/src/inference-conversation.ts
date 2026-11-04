import { z } from "zod";

import { briefObservationSchema } from "./inference-brief";
import { inferenceContextParamsSchema } from "./inference-context";

const generation = z.number().int().min(0).max(2_147_483_647);
const question = z.string().trim().min(1).max(500);
const requestId = z.uuid();

export const conversationParamsSchema = z.strictObject({
  briefRequestId: requestId,
});

export const conversationChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    generation,
    kind: z.literal("question"),
    question,
    requestId,
  }),
  z.strictObject({ generation, kind: z.literal("stop"), requestId }),
  z.strictObject({ generation, kind: z.literal("clear") }),
]);

const binding = {
  ...inferenceContextParamsSchema.shape,
  ...conversationParamsSchema.shape,
  generation,
};

const exchange = z.strictObject({ question, requestId });

export const conversationViewSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("disabled") }),
  z.strictObject({ state: z.literal("missing") }),
  z.strictObject({ ...binding, state: z.literal("outdated") }),
  z.strictObject({
    ...binding,
    exchanges: z
      .array(
        z.discriminatedUnion("state", [
          exchange.extend({
            observations: z.array(briefObservationSchema).min(1).max(10),
            state: z.literal("answered"),
          }),
          exchange.extend({
            state: z.enum([
              "pending",
              "failed",
              "interrupted",
              "stopped",
              "insufficient",
            ]),
          }),
        ])
      )
      .max(24),
    notice: z
      .enum([
        "account_limit",
        "global_limit",
        "paused",
        "conversation_limit",
        "changed",
      ])
      .nullable(),
    state: z.literal("ready"),
  }),
]);

export type ConversationChange = z.infer<typeof conversationChangeSchema>;

export type ConversationView = z.infer<typeof conversationViewSchema>;
