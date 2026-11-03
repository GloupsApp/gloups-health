import { z } from "zod";

import {
  appleHealthMovementSampleSchema,
  appleHealthSleepSamplesSchema,
  appleHealthWorkoutSamplesSchema,
} from "./apple-health";

const instant = z.iso.datetime();

const stream = z.enum([
  "active_energy",
  "exercise",
  "sleep",
  "steps",
  "workout",
]);

export const appleHealthAnchorSchema = z
  .string()
  .min(1)
  .max(8192)
  .regex(/^[\w+/=-]+$/u);

const revision = z.number().int().min(0).max(2_147_483_646);

const cursor = z.strictObject({
  anchor: appleHealthAnchorSchema,
  importedAt: instant,
  readable: z.boolean(),
  revision,
  since: instant,
  stream,
});

export const appleHealthConnectionSchema = z.discriminatedUnion("phase", [
  z.strictObject({ generation: z.uuid(), phase: z.literal("disconnected") }),
  z.strictObject({
    cursors: z.array(cursor).max(5),
    deviceId: z.uuid(),
    generation: z.uuid(),
    phase: z.enum(["active", "paused"]),
    since: instant,
  }),
]);

const availableConnection = z.strictObject({
  connection: appleHealthConnectionSchema.nullable(),
  settingsRevision: revision,
  state: z.literal("available"),
  storageGranted: z.boolean(),
});

const unavailable = z.strictObject({ state: z.literal("unavailable") });

export const appleHealthConnectionViewSchema = z.discriminatedUnion("state", [
  unavailable,
  availableConnection,
]);

export const appleHealthStatusViewSchema = z.discriminatedUnion("state", [
  unavailable,
  availableConnection.extend({ lastImportedAt: instant.nullable() }),
]);

export const appleHealthConnectionChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    deviceId: z.uuid(),
    expectedGeneration: z.uuid().nullable(),
    expectedSettingsRevision: revision,
    kind: z.literal("connect"),
  }),
  z.strictObject({ expectedGeneration: z.uuid(), kind: z.literal("pause") }),
  z.strictObject({ expectedGeneration: z.uuid(), kind: z.literal("remove") }),
]);

const batch = {
  anchor: appleHealthAnchorSchema,
  deviceId: z.uuid(),
  expectedRevision: revision,
  expectedSettingsRevision: revision,
  generation: z.uuid(),
  removed: z.array(z.uuid()).max(4096),
  replaceSince: instant.nullable(),
};

export const appleHealthBatchSchema = z
  .discriminatedUnion("stream", [
    z.strictObject({
      ...batch,
      added: appleHealthSleepSamplesSchema,
      stream: z.literal("sleep"),
    }),
    z.strictObject({
      ...batch,
      added: appleHealthWorkoutSamplesSchema,
      stream: z.literal("workout"),
    }),
    z.strictObject({
      ...batch,
      added: z.array(appleHealthMovementSampleSchema).max(4096),
      stream: z.enum(["active_energy", "exercise", "steps"]),
    }),
  ])
  .refine(
    (input) =>
      new Set(input.added.map(({ id }) => id)).size === input.added.length &&
      (input.replaceSince === null ||
        (input.added.length > 0 && input.removed.length === 0)) &&
      (input.stream === "sleep" ||
        input.stream === "workout" ||
        input.added.every(({ kind }) => kind === input.stream))
  );

export type AppleHealthBatch = z.infer<typeof appleHealthBatchSchema>;

export type AppleHealthConnectionChange = z.infer<
  typeof appleHealthConnectionChangeSchema
>;

export type AppleHealthConnectionView = z.infer<
  typeof appleHealthConnectionViewSchema
>;

export type AppleHealthStatusView = z.infer<typeof appleHealthStatusViewSchema>;
