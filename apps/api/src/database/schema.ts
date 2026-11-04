import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export { rateLimit } from "@database/auth-rate-limit.schema";

export const user = pgTable("auth_user", {
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  email: text().notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  id: text().primaryKey(),
  image: text(),
  name: text().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const session = pgTable(
  "auth_session",
  {
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    id: text().primaryKey(),
    ipAddress: text("ip_address"),
    token: text().notNull().unique(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_user_idx").on(table.userId)]
);

export const account = pgTable(
  "auth_account",
  {
    accessToken: text("access_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    accountId: text("account_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: text().primaryKey(),
    idToken: text("id_token"),
    password: text(),
    providerId: text("provider_id").notNull(),
    refreshToken: text("refresh_token"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("account_user_idx").on(table.userId),
    uniqueIndex("account_provider_subject_idx").on(
      table.providerId,
      table.accountId
    ),
  ]
);

// Provider subjects, never email addresses, identify a revoked method.
export const providerRevocation = pgTable("auth_provider_revocation", {
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  disabled: boolean().notNull().default(false),
  id: text().primaryKey(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const verification = pgTable(
  "auth_verification",
  {
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    id: text().primaryKey(),
    identifier: text().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    value: text().notNull(),
  },
  (table) => [
    index("verification_identifier_idx").on(table.identifier),
    uniqueIndex("email_verification_token_idx")
      .on(table.identifier)
      .where(sql`${table.identifier} like 'email-verification:%'`),
  ]
);

export const gloupsAccount = pgTable("gloups_account", {
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  id: uuid().primaryKey(),
  identityId: text("identity_id")
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const companionSettings = pgTable(
  "companion_settings",
  {
    accountId: uuid("account_id")
      .primaryKey()
      .references(() => gloupsAccount.id, { onDelete: "cascade" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }).notNull(),
    focus: text({
      enum: ["sleep_consistency", "everyday_movement", "understanding_meals"],
    }),
    revision: integer().notNull(),
    storageGranted: boolean("storage_granted").notNull(),
    wordingVersion: text("wording_version", {
      enum: ["health-storage-v1"],
    }).notNull(),
  },
  (table) => [
    check("companion_settings_revision_positive", sql`${table.revision} > 0`),
    check(
      "companion_settings_focus_valid",
      sql`${table.focus} IS NULL OR ${table.focus} IN ('sleep_consistency', 'everyday_movement', 'understanding_meals')`
    ),
    check(
      "companion_settings_wording_valid",
      sql`${table.wordingVersion} = 'health-storage-v1'`
    ),
  ]
);

export const companionPurposeDecision = pgTable(
  "companion_purpose_decision",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => gloupsAccount.id, { onDelete: "cascade" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }).notNull(),
    granted: boolean().notNull(),
    purpose: text({ enum: ["health_record_storage"] }).notNull(),
    revision: integer().notNull(),
    wordingVersion: text("wording_version", {
      enum: ["health-storage-v1"],
    }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.revision] }),
    check("companion_decision_revision_positive", sql`${table.revision} > 0`),
    check(
      "companion_decision_purpose_valid",
      sql`${table.purpose} = 'health_record_storage'`
    ),
    check(
      "companion_decision_wording_valid",
      sql`${table.wordingVersion} = 'health-storage-v1'`
    ),
  ]
);

export const companionSharingDecision = pgTable(
  "companion_sharing_decision",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => gloupsAccount.id, { onDelete: "cascade" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }).notNull(),
    generation: integer().notNull(),
    granted: boolean().notNull(),
    policyKey: text("policy_key").notNull(),
    requestId: uuid("request_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.generation] }),
    uniqueIndex("companion_sharing_request_unique").on(
      table.accountId,
      table.requestId
    ),
    check(
      "companion_sharing_generation_positive",
      sql`${table.generation} > 0`
    ),
    check(
      "companion_sharing_policy_key_bounded",
      sql`length(${table.policyKey}) BETWEEN 1 AND 300`
    ),
  ]
);

export const companionInferenceControl = pgTable(
  "companion_inference_control",
  { paused: boolean().notNull(), singleton: boolean().primaryKey() },
  (table) => [
    check("companion_inference_control_singleton", sql`${table.singleton}`),
  ]
);

export const companionInferenceBudget = pgTable(
  "companion_inference_budget",
  {
    allocatedUnits: integer("allocated_units").notNull(),
    singleton: boolean().primaryKey(),
  },
  (table) => [
    check("companion_inference_budget_singleton", sql`${table.singleton}`),
    check(
      "companion_inference_allocated_nonnegative",
      sql`${table.allocatedUnits} >= 0`
    ),
  ]
);

export const companionInferenceAttempt = pgTable(
  "companion_inference_attempt",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => gloupsAccount.id, { onDelete: "cascade" }),
    budgetDay: date("budget_day").notNull(),
    contextRevision: text("context_revision").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    date: date().notNull(),
    operation: text({
      enum: ["brief", "follow_up", "weekly_review"],
    }).notNull(),
    permissionGeneration: integer("permission_generation").notNull(),
    replacesRequestId: uuid("replaces_request_id"),
    requestId: uuid("request_id").notNull(),
    reservedUnits: integer("reserved_units").notNull(),
    result: jsonb(),
    settledUnits: integer("settled_units"),
    state: text({
      enum: ["pending", "completed", "failed", "retired", "disabled"],
    }).notNull(),
    timeZone: text("time_zone").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.requestId] }),
    foreignKey({
      columns: [table.accountId, table.replacesRequestId],
      foreignColumns: [table.accountId, table.requestId],
      name: "companion_inference_replaced_request_fk",
    }),
    index("companion_inference_account_budget_idx").on(
      table.accountId,
      table.budgetDay
    ),
    index("companion_inference_account_selection_idx").on(
      table.accountId,
      table.operation,
      table.date,
      table.timeZone,
      table.createdAt
    ),
    check(
      "companion_inference_operation_valid",
      sql`${table.operation} IN ('brief', 'follow_up', 'weekly_review')`
    ),
    check(
      "companion_inference_revision_valid",
      sql`${table.contextRevision} ~ '^[a-f0-9]{64}$' AND ${table.permissionGeneration} > 0`
    ),
    check(
      "companion_inference_replacement_valid",
      sql`${table.replacesRequestId} IS NULL OR (${table.operation} = 'brief' AND ${table.replacesRequestId} <> ${table.requestId})`
    ),
    check(
      "companion_inference_units_valid",
      sql`${table.reservedUnits} > 0 AND ${table.settledUnits} BETWEEN 0 AND ${table.reservedUnits}`
    ),
    check(
      "companion_inference_result_valid",
      sql`
      (${table.state} = 'completed' AND ${table.result} IS NOT NULL AND ${table.settledUnits} IS NOT NULL)
      OR (${table.state} = 'pending' AND ${table.result} IS NULL AND ${table.settledUnits} IS NULL)
      OR (${table.state} IN ('failed', 'retired', 'disabled') AND ${table.result} IS NULL)
    `
    ),
  ]
);

export const companionConversation = pgTable(
  "companion_conversation",
  {
    accountId: uuid("account_id").notNull(),
    briefRequestId: uuid("brief_request_id").notNull(),
    generation: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.briefRequestId] }),
    foreignKey({
      columns: [table.accountId, table.briefRequestId],
      foreignColumns: [
        companionInferenceAttempt.accountId,
        companionInferenceAttempt.requestId,
      ],
      name: "companion_conversation_brief_fk",
    }).onDelete("cascade"),
    check(
      "companion_conversation_generation_valid",
      sql`${table.generation} >= 0`
    ),
  ]
);

export const companionConversationQuestion = pgTable(
  "companion_conversation_question",
  {
    accountId: uuid("account_id").notNull(),
    briefRequestId: uuid("brief_request_id").notNull(),
    question: text().notNull(),
    requestId: uuid("request_id").notNull(),
    stopped: boolean().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.requestId] }),
    foreignKey({
      columns: [table.accountId, table.briefRequestId],
      foreignColumns: [
        companionConversation.accountId,
        companionConversation.briefRequestId,
      ],
      name: "companion_conversation_question_conversation_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.accountId, table.requestId],
      foreignColumns: [
        companionInferenceAttempt.accountId,
        companionInferenceAttempt.requestId,
      ],
      name: "companion_conversation_question_attempt_fk",
    }).onDelete("cascade"),
    index("companion_conversation_question_brief_idx").on(
      table.accountId,
      table.briefRequestId
    ),
    check(
      "companion_conversation_question_bounded",
      sql`length(${table.question}) BETWEEN 1 AND 500`
    ),
  ]
);

export const companionCommandReceipt = pgTable(
  "companion_command_receipt",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => gloupsAccount.id, { onDelete: "cascade" }),
    date: date(),
    digest: text().notNull(),
    kind: text({
      enum: [
        "settings",
        "create_check_in",
        "edit_check_in",
        "delete_check_in",
        "meal",
      ],
    }).notNull(),
    requestId: uuid("request_id").notNull(),
    revision: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.requestId] }),
    check("companion_receipt_revision_positive", sql`${table.revision} > 0`),
    check(
      "companion_receipt_target_valid",
      sql`(${table.kind} = 'settings' AND ${table.date} IS NULL) OR (${table.kind} IN ('create_check_in', 'edit_check_in', 'delete_check_in', 'meal') AND ${table.date} IS NOT NULL)`
    ),
    check(
      "companion_receipt_kind_valid",
      sql`${table.kind} IN ('settings', 'create_check_in', 'edit_check_in', 'delete_check_in', 'meal')`
    ),
    check(
      "companion_receipt_digest_valid",
      sql`${table.digest} ~ '^[0-9a-f]{64}$'`
    ),
  ]
);

export const companionDay = pgTable(
  "companion_day",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => gloupsAccount.id, { onDelete: "cascade" }),
    date: date().notNull(),
    deleted: boolean().notNull().default(false),
    energy: integer().$type<1 | 2 | 3 | 4 | 5>(),
    mood: integer().$type<1 | 2 | 3 | 4 | 5>(),
    note: text(),
    observedAt: timestamp("observed_at", { withTimezone: true }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }),
    revision: integer().notNull(),
    timeZone: text("time_zone"),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.date] }),
    check("companion_day_revision_positive", sql`${table.revision} > 0`),
    check(
      "companion_day_payload_valid",
      sql`
      (${table.deleted} AND ${table.energy} IS NULL AND ${table.mood} IS NULL AND ${table.note} IS NULL AND ${table.observedAt} IS NULL AND ${table.timeZone} IS NULL AND ${table.recordedAt} IS NULL AND ${table.updatedAt} IS NULL)
      OR (NOT ${table.deleted} AND ${table.energy} IS NOT NULL AND ${table.mood} IS NOT NULL AND ${table.observedAt} IS NOT NULL AND ${table.timeZone} IS NOT NULL AND ${table.recordedAt} IS NOT NULL AND ${table.updatedAt} IS NOT NULL)
    `
    ),
    check("companion_day_energy_valid", sql`${table.energy} BETWEEN 1 AND 5`),
    check("companion_day_mood_valid", sql`${table.mood} BETWEEN 1 AND 5`),
    check(
      "companion_day_note_bounded",
      sql`${table.note} IS NULL OR (length(${table.note}) BETWEEN 1 AND 500 AND length(btrim(${table.note})) > 0)`
    ),
  ]
);

export const companionMeal = pgTable(
  "companion_meal",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => gloupsAccount.id, { onDelete: "cascade" }),
    consumedAt: timestamp("consumed_at", { withTimezone: true }).notNull(),
    date: date().notNull(),
    details: text(),
    id: uuid().notNull(),
    name: text().notNull(),
    nutrition: jsonb(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
    revision: integer().notNull(),
    timeZone: text("time_zone").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.id] }),
    index("companion_meal_day_idx").on(
      table.accountId,
      table.date,
      table.consumedAt
    ),
    check("companion_meal_revision_positive", sql`${table.revision} > 0`),
    check(
      "companion_meal_name_bounded",
      sql`length(btrim(${table.name})) BETWEEN 1 AND 100`
    ),
    check(
      "companion_meal_details_bounded",
      sql`${table.details} IS NULL OR length(btrim(${table.details})) BETWEEN 1 AND 500`
    ),
  ]
);

export const appleHealthSleep = pgTable(
  "apple_health_sleep",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => gloupsAccount.id, { onDelete: "cascade" }),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull(),
    payload: jsonb().notNull(),
    sampleId: uuid("sample_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.sampleId] }),
    index("apple_health_sleep_account_end_idx").on(
      table.accountId,
      table.endsAt
    ),
  ]
);

export const appleHealthMovement = pgTable(
  "apple_health_movement",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => gloupsAccount.id, { onDelete: "cascade" }),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true }),
    payload: jsonb().notNull(),
    sampleId: uuid("sample_id").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.sampleId] }),
    index("apple_health_movement_account_start_idx").on(
      table.accountId,
      table.startsAt
    ),
  ]
);

export const appleHealthMovementImport = pgTable(
  "apple_health_movement_import",
  {
    accountId: uuid("account_id")
      .primaryKey()
      .references(() => gloupsAccount.id, { onDelete: "cascade" }),
    lastImportedAt: timestamp("last_imported_at", {
      withTimezone: true,
    }).notNull(),
  }
);

export const appleHealthWorkout = pgTable(
  "apple_health_workout",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => gloupsAccount.id, { onDelete: "cascade" }),
    importedAt: timestamp("imported_at", { withTimezone: true }),
    payload: jsonb().notNull(),
    sampleId: uuid("sample_id").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.sampleId] }),
    index("apple_health_workout_account_start_idx").on(
      table.accountId,
      table.startsAt
    ),
  ]
);

export const appleHealthWorkoutImport = pgTable("apple_health_workout_import", {
  accountId: uuid("account_id")
    .primaryKey()
    .references(() => gloupsAccount.id, { onDelete: "cascade" }),
  lastImportedAt: timestamp("last_imported_at", {
    withTimezone: true,
  }).notNull(),
});

export const appleHealthConnection = pgTable("apple_health_connection", {
  accountId: uuid("account_id")
    .primaryKey()
    .references(() => gloupsAccount.id, { onDelete: "cascade" }),
  payload: jsonb().notNull(),
});

export const appleHealthImports = pgTable(
  "apple_health_imports",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => gloupsAccount.id, { onDelete: "cascade" }),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull(),
    stream: text({ enum: ["sleep", "movement", "workouts"] }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.stream] }),
    check(
      "apple_health_imports_stream_valid",
      sql`${table.stream} IN ('sleep', 'movement', 'workouts')`
    ),
  ]
);
