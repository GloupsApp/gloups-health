import { z } from "zod";

export const accountViewSchema = z.strictObject({
  account: z.strictObject({ id: z.uuid() }),
  user: z.strictObject({
    email: z.email(),
    emailVerified: z.literal(true),
    name: z.string(),
  }),
});

export const accountQuerySchema = z.strictObject({});

export const apiErrorSchema = z.strictObject({
  error: z.strictObject({
    code: z.enum([
      "AUTH_REQUIRED",
      "EMAIL_UNVERIFIED",
      "INVALID_REQUEST",
      "NOT_FOUND",
      "RATE_LIMITED",
      "REVISION_CONFLICT",
      "COMMAND_CONFLICT",
      "SERVICE_UNAVAILABLE",
    ]),
    requestId: z.uuid(),
  }),
});

export const passwordPolicy = {
  maximumLength: 128,
  minimumLength: 15,
} as const;

export const passwordSchema = z
  .string()
  .min(passwordPolicy.minimumLength)
  .max(passwordPolicy.maximumLength);

export const credentialsSchema = z.strictObject({
  email: z.email().max(254),
  password: passwordSchema,
});

export const registrationSchema = credentialsSchema.extend({
  name: z.string().max(100),
});

export const authErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
});

export type AccountView = z.infer<typeof accountViewSchema>;

export const healthStoragePurpose = {
  purpose: "health_record_storage",
  wording:
    "Allow Gloups to store your health records so you can review them in your diary. You can withdraw this permission in settings. Withdrawal stops new storage and hides retained records. Removal is a separate choice.",
  wordingVersion: "health-storage-v1",
} as const;

export const wellnessFocusSchema = z.enum([
  "sleep_consistency",
  "everyday_movement",
  "understanding_meals",
]);

const revisionSchema = z.number().int().min(0).max(2_147_483_647);

export const companionSettingsSchema = z.strictObject({
  focus: wellnessFocusSchema.nullable(),
  revision: revisionSchema,
  storage: z
    .strictObject({
      decidedAt: z.iso.datetime(),
      granted: z.boolean(),
      purpose: z.literal(healthStoragePurpose.purpose),
      wordingVersion: z.literal(healthStoragePurpose.wordingVersion),
    })
    .nullable(),
});

export const companionCommandSchema = z.strictObject({
  expectedSettingsRevision: revisionSchema,
  focus: wellnessFocusSchema.nullable(),
  kind: z.literal("settings"),
  requestId: z.uuid(),
  storage: z.strictObject({
    granted: z.boolean(),
    wordingVersion: z.literal(healthStoragePurpose.wordingVersion),
  }),
});

export const companionCommandResultSchema = z.strictObject({
  appliedRevision: revisionSchema,
  requestId: z.uuid(),
  settings: companionSettingsSchema,
});

export const companionDayParamsSchema = z.strictObject({ date: z.iso.date() });

export const companionCommandParamsSchema = z.strictObject({
  commandId: z.uuid(),
});

export const companionDayViewSchema = z.strictObject({
  day: z.discriminatedUnion("state", [
    z.strictObject({
      date: z.iso.date(),
      revision: revisionSchema,
      state: z.literal("empty"),
    }),
    z.strictObject({
      date: z.iso.date(),
      revision: revisionSchema,
      state: z.literal("restricted"),
    }),
  ]),
  settings: companionSettingsSchema,
});

export type CompanionSettings = z.infer<typeof companionSettingsSchema>;

export type CompanionCommand = z.infer<typeof companionCommandSchema>;

export type CompanionCommandResult = z.infer<
  typeof companionCommandResultSchema
>;

export type CompanionDayView = z.infer<typeof companionDayViewSchema>;

export type CompanionDayParams = z.infer<typeof companionDayParamsSchema>;

export type CompanionCommandParams = z.infer<
  typeof companionCommandParamsSchema
>;

export type ApiError = z.infer<typeof apiErrorSchema>;

export type ApiErrorCode = z.infer<typeof apiErrorSchema>["error"]["code"];

export const mobileTelemetryEventSchema = z.strictObject({
  count: z.number().int().min(1).max(10_000).optional(),
  durationMs: z.number().finite().min(0).max(300_000).optional(),
  name: z.enum(["journey", "http", "startup", "js_error", "queue_dropped"]),
  operation: z.enum([
    "auth_sign_in",
    "auth_sign_up",
    "auth_verify_email",
    "auth_recover",
    "auth_reset_password",
    "provider_sign_in",
    "provider_link",
    "account_refresh",
    "sign_out_local",
    "sign_out_remote",
    "methods_load",
    "methods_password",
    "methods_unlink",
    "sessions_revoke",
    "providers_load",
    "app_start",
    "event_loop",
    "unhandled_js",
    "render_js",
    "queue",
    "unknown",
  ]),
  outcome: z.enum([
    "success",
    "error",
    "cancelled",
    "session_retired",
    "invalid_input",
    "unauthenticated",
    "unavailable",
    "dropped",
    "http_2xx",
    "http_3xx",
    "http_4xx",
    "http_5xx",
    "network_error",
  ]),
  platform: z.enum(["ios", "android"]),
  release: z.string().regex(/^[\w.+-]{1,64}$/u),
  requestId: z.uuid().optional(),
  timestamp: z.iso.datetime(),
});

export const mobileTelemetryBatchSchema = z.strictObject({
  events: z.array(mobileTelemetryEventSchema).min(1).max(20),
  schemaVersion: z.literal(1),
});

export const mobileTelemetryAcceptedSchema = z.strictObject({
  accepted: z.literal(true),
});

export type MobileTelemetryEvent = z.infer<typeof mobileTelemetryEventSchema>;

export type MobileTelemetryBatch = z.infer<typeof mobileTelemetryBatchSchema>;
