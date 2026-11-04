import { z } from "zod";

import { appleHealthDaySchema } from "./apple-health";
import { dailyHealthComparisonSchema, dailyHealthSchema } from "./daily-health";
import {
  mealNutritionSchema,
  mealNutritionSummarySchema,
} from "./meal-nutrition";

export { mealNutritionSchema, portionUnitSchema } from "./meal-nutrition";

export type { MealNutrition, MealNutritionSummary } from "./meal-nutrition";

export { sharingChangeSchema, sharingViewSchema } from "./companion-sharing";

export type { SharingChange, SharingView } from "./companion-sharing";

export {
  inferenceContextParamsSchema,
  inferenceContextSchema,
} from "./inference-context";

export type { InferenceContext } from "./inference-context";

export {
  briefRequestSchema,
  briefResultSchema,
  briefViewSchema,
} from "./inference-brief";

export type { BriefRequest, BriefView } from "./inference-brief";

export {
  conversationChangeSchema,
  conversationParamsSchema,
  conversationViewSchema,
} from "./inference-conversation";

export type {
  ConversationChange,
  ConversationView,
} from "./inference-conversation";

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
      "STORAGE_REQUIRED",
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

const settingsCommandSchema = z.strictObject({
  expectedSettingsRevision: revisionSchema,
  focus: wellnessFocusSchema.nullable(),
  kind: z.literal("settings"),
  requestId: z.uuid(),
  storage: z.strictObject({
    granted: z.boolean(),
    wordingVersion: z.literal(healthStoragePurpose.wordingVersion),
  }),
});

export const checkInRatingSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);

const timeZoneSchema = z
  .string()
  .max(100)
  .refine((value) => {
    try {
      return (
        !/^[+-]/u.test(value) &&
        new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions()
          .timeZone.length > 0
      );
    } catch {
      return false;
    }
  });

const checkInFields = {
  energy: checkInRatingSchema,
  mood: checkInRatingSchema,
  note: z
    .string()
    .min(1)
    .max(500)
    .refine((value) => value.trim().length > 0)
    .optional(),
  observedAt: z.iso.datetime({ offset: true }),
  timeZone: timeZoneSchema,
};

const createCheckInCommandSchema = z.strictObject({
  ...checkInFields,
  calendarDate: z.iso.date(),
  expectedDayRevision: revisionSchema,
  expectedSettingsRevision: revisionSchema,
  kind: z.literal("create_check_in"),
  requestId: z.uuid(),
});

const editCheckInCommandSchema = z.strictObject({
  calendarDate: z.iso.date(),
  energy: checkInFields.energy,
  expectedDayRevision: revisionSchema,
  expectedSettingsRevision: revisionSchema,
  kind: z.literal("edit_check_in"),
  mood: checkInFields.mood,
  note: checkInFields.note,
  requestId: z.uuid(),
});

const deleteCheckInCommandSchema = z.strictObject({
  calendarDate: z.iso.date(),
  expectedDayRevision: revisionSchema,
  kind: z.literal("delete_check_in"),
  requestId: z.uuid(),
});

const mealEntryFields = {
  consumedAt: z.iso.datetime({ offset: true }),
  details: z.string().trim().min(1).max(500).nullable(),
  name: z.string().trim().min(1).max(100),
  nutrition: mealNutritionSchema.nullable().optional(),
  timeZone: timeZoneSchema,
};

const createMealCommandSchema = z.strictObject({
  ...mealEntryFields,
  calendarDate: z.iso.date(),
  expectedSettingsRevision: revisionSchema,
  kind: z.literal("create_meal"),
  requestId: z.uuid(),
});

const editMealCommandSchema = createMealCommandSchema.extend({
  expectedMealRevision: revisionSchema,
  kind: z.literal("edit_meal"),
  mealId: z.uuid(),
});

const deleteMealCommandSchema = z.strictObject({
  calendarDate: z.iso.date(),
  expectedMealRevision: revisionSchema,
  kind: z.literal("delete_meal"),
  mealId: z.uuid(),
  requestId: z.uuid(),
});

export const mealSchema = z.strictObject({
  ...mealEntryFields,
  id: z.uuid(),
  nutrition: mealNutritionSchema.optional(),
  recordedAt: z.iso.datetime(),
  revision: revisionSchema,
  source: z.literal("manual"),
  updatedAt: z.iso.datetime(),
});

const mealDaySchema = z.strictObject({
  date: z.iso.date(),
  meals: z.array(mealSchema),
  nutrition: mealNutritionSummarySchema.optional(),
});

export const mealDayViewSchema = z.strictObject({
  mealDay: mealDaySchema,
  settings: companionSettingsSchema,
});

export type Meal = z.infer<typeof mealSchema>;

export type MealDayView = z.infer<typeof mealDayViewSchema>;

export const companionCommandSchema = z.discriminatedUnion("kind", [
  settingsCommandSchema,
  createCheckInCommandSchema,
  editCheckInCommandSchema,
  deleteCheckInCommandSchema,
  createMealCommandSchema,
  editMealCommandSchema,
  deleteMealCommandSchema,
]);

export const checkInSchema = z.strictObject({
  ...checkInFields,
  recordedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const companionDaySchema = z.discriminatedUnion("state", [
  z.strictObject({
    date: z.iso.date(),
    revision: revisionSchema,
    state: z.literal("empty"),
  }),
  z.strictObject({
    date: z.iso.date(),
    retained: z.boolean(),
    revision: revisionSchema,
    state: z.literal("restricted"),
  }),
  z.strictObject({
    checkIn: checkInSchema,
    date: z.iso.date(),
    revision: revisionSchema,
    state: z.literal("recorded"),
  }),
]);

const settingsCommandResultSchema = z.strictObject({
  appliedRevision: revisionSchema,
  requestId: z.uuid(),
  settings: companionSettingsSchema,
});

export const checkInCommandResultSchema = settingsCommandResultSchema.extend({
  day: companionDaySchema,
});

export const mealCommandResultSchema = settingsCommandResultSchema.extend({
  mealDay: mealDaySchema,
});

export const companionCommandResultSchema = z.union([
  settingsCommandResultSchema,
  checkInCommandResultSchema,
  mealCommandResultSchema,
]);

export const companionDayParamsSchema = z.strictObject({ date: z.iso.date() });

export const companionCommandParamsSchema = z.strictObject({
  commandId: z.uuid(),
});

export const companionDayViewSchema = z.strictObject({
  day: companionDaySchema,
  settings: companionSettingsSchema,
});

const dailyContextBase = appleHealthDaySchema.extend({
  revision: z.string().regex(/^[a-f0-9]{64}$/u),
});

export const dailyContextSchema = z.discriminatedUnion("state", [
  dailyContextBase.extend({ state: z.literal("storage_required") }),
  dailyContextBase.extend({
    checkIn: companionDaySchema,
    health: dailyHealthSchema,
    mealDay: mealDaySchema,
    state: z.literal("ready"),
  }),
]);

export type DailyContext = z.infer<typeof dailyContextSchema>;

export const dailyHistoryParamsSchema = appleHealthDaySchema.extend({
  date: z.iso.date().refine((date) => date >= "0001-01-14"),
  period: z.enum(["7", "14"]),
});

const dailyHistoryBase = appleHealthDaySchema.extend({
  period: z.union([z.literal(7), z.literal(14)]),
});

export const dailyHistorySchema = z.discriminatedUnion("state", [
  dailyHistoryBase.extend({ state: z.literal("storage_required") }),
  dailyHistoryBase.extend({
    days: z
      .array(
        z.strictObject({
          checkIn: z
            .strictObject({
              energy: checkInRatingSchema,
              mood: checkInRatingSchema,
            })
            .nullable(),
          date: z.iso.date(),
          health: dailyHealthComparisonSchema,
          mealCount: z.number().int().nonnegative(),
          revision: z.string().regex(/^[a-f0-9]{64}$/u),
        })
      )
      .min(7)
      .max(14),
    state: z.literal("ready"),
  }),
]);

export type DailyHistory = z.infer<typeof dailyHistorySchema>;

export type DailyHistoryParams = z.infer<typeof dailyHistoryParamsSchema>;

export type CompanionSettings = z.infer<typeof companionSettingsSchema>;

export type CompanionCommand = z.infer<typeof companionCommandSchema>;

export type CompanionCommandResult = z.infer<
  typeof companionCommandResultSchema
>;

export type CheckInCommandResult = z.infer<typeof checkInCommandResultSchema>;

export type CheckInRating = z.infer<typeof checkInRatingSchema>;

export type CheckIn = z.infer<typeof checkInSchema>;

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

export {
  appleHealthDaySchema,
  appleHealthMovementSampleSchema,
  appleHealthMovementSamplesSchema,
  appleHealthMovementViewSchema,
  appleHealthSleepSampleSchema,
  appleHealthSleepSamplesSchema,
  appleHealthSleepViewSchema,
  appleHealthTimeZoneSchema,
  appleHealthWorkoutSampleSchema,
  appleHealthWorkoutSamplesSchema,
} from "./apple-health";

export type {
  AppleHealthDay,
  AppleHealthMovementView,
  AppleHealthSleepView,
} from "./apple-health";

export {
  appleHealthAnchorSchema,
  appleHealthBatchSchema,
  appleHealthConnectionChangeSchema,
  appleHealthConnectionSchema,
  appleHealthConnectionViewSchema,
  appleHealthStatusViewSchema,
} from "./apple-health-sync";

export type {
  AppleHealthBatch,
  AppleHealthConnectionChange,
  AppleHealthConnectionView,
  AppleHealthStatusView,
} from "./apple-health-sync";
