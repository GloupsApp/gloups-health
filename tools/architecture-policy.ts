export type SourceRole =
  | "configuration"
  | "contract"
  | "cqrs-message"
  | "handler"
  | "integration"
  | "message"
  | "model"
  | "operation"
  | "port"
  | "query"
  | "query-handler"
  | "read-port"
  | "repository"
  | "transport"
  | "wiring";

export interface FeaturePolicy {
  name: string;
  root: string;
  files: Readonly<Record<string, SourceRole>>;
  publicFiles: Readonly<Record<string, readonly string[]>>;
  providerExports: Readonly<Record<string, readonly string[]>>;
  frameworkModules?: Readonly<Record<string, readonly string[]>>;
  tableOwners?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

const schemaTableOwners = {
  account: "authentication",
  appleHealthConnection: "companion",
  appleHealthImports: "companion",
  appleHealthMovement: "companion",
  appleHealthMovementImport: "companion",
  appleHealthSleep: "companion",
  appleHealthWorkout: "companion",
  appleHealthWorkoutImport: "companion",
  companionCommandReceipt: "companion",
  companionConversation: "companion",
  companionConversationQuestion: "companion",
  companionDay: "companion",
  companionInferenceAttempt: "companion",
  companionInferenceBudget: "companion",
  companionInferenceControl: "companion",
  companionMeal: "companion",
  companionPurposeDecision: "companion",
  companionSettings: "companion",
  companionSharingDecision: "companion",
  gloupsAccount: "accounts",
  providerRevocation: "authentication",
  rateLimit: "authentication",
  session: "authentication",
  user: "authentication",
  verification: "authentication",
};

/** File responsibilities are explicit; changing a directory name never grants access. */
export const apiFeatures: readonly FeaturePolicy[] = [
  {
    files: {
      "api-config.module.ts": "wiring",
      "app.module.ts": "wiring",
      "application/command-request.ts": "message",
      "application/execute-idempotent-command.ts": "operation",
      "config.ts": "configuration",
      "generate-openapi.ts": "wiring",
      "health.controller.ts": "transport",
      "http-application.ts": "wiring",
      "http-errors.filter.ts": "transport",
      "instrumentation.ts": "wiring",
      "main.ts": "wiring",
      "migrate.ts": "wiring",
      "openapi.ts": "transport",
      "public-route.decorator.ts": "transport",
      "startup-failure.ts": "wiring",
    },
    frameworkModules: {
      "@nestjs/config": ["ConfigModule"],
      "@nestjs/cqrs": ["CqrsModule"],
    },
    name: "api",
    providerExports: { AppModule: [] },
    publicFiles: {
      "api-config.module.ts": ["API_CONFIG", "ApiConfigModule"],
      "application/command-request.ts": [
        "CommandFingerprint",
        "CommandRequest",
      ],
      "application/execute-idempotent-command.ts": ["executeIdempotentCommand"],
      "config.ts": ["ApiConfig", "readConfig"],
      "http-errors.filter.ts": ["httpErrors", "sendError"],
      "openapi.ts": [
        "ApiAccountAccess",
        "ApiContractOperation",
        "ApiErrorResponses",
        "apiSchemaRef",
        "openApiSchemas",
      ],
      "public-route.decorator.ts": ["Public"],
    },
    root: ".",
  },
  {
    files: {
      "api-logger.ts": "integration",
      "api-metrics.ts": "integration",
      "failure-location.ts": "integration",
      "http-route.ts": "integration",
      "mobile-telemetry-http.ts": "transport",
      "mobile-telemetry.controller.ts": "transport",
      "mobile-telemetry.ts": "transport",
      "observability.module.ts": "wiring",
      "operational-log.ts": "integration",
      "operational-telemetry.port.ts": "transport",
      "posthog-telemetry.ts": "integration",
      "private-posthog.ts": "integration",
      "private-span-exporter.ts": "integration",
      "public.ts": "contract",
      "runtime-telemetry.ts": "integration",
      "tracing.ts": "integration",
    },
    name: "observability",
    providerExports: {
      ObservabilityModule: ["ApiLogger", "OperationalTelemetry"],
    },
    publicFiles: {
      "api-logger.ts": ["ApiLogger"],
      "operational-telemetry.port.ts": [
        "OperationalTelemetry",
        "DependencyObservation",
        "FailureObservation",
        "InferenceOutcome",
      ],
      "public.ts": ["ApiLogger", "ObservabilityModule", "OperationalTelemetry"],
      "tracing.ts": ["startTracing", "shutdownTracing"],
    },
    root: "modules/observability",
  },
  {
    files: {
      "auth-rate-limit.schema.ts": "integration",
      "database-readiness.port.ts": "port",
      "database.module.ts": "wiring",
      "database.ts": "integration",
      "drizzle-readiness.ts": "integration",
      "public.ts": "integration",
      "schema.ts": "integration",
    },
    frameworkModules: { "@nestjs/drizzle": ["DrizzleModule"] },
    name: "database",
    providerExports: {
      DatabaseModule: ["DATABASE_READY", "DATABASE_POOL_STATS"],
    },
    publicFiles: {
      "database-readiness.port.ts": [
        "DATABASE_READY",
        "DATABASE_POOL_STATS",
        "DatabasePoolStats",
      ],
      "database.module.ts": ["DatabaseModule"],
      "public.ts": [
        "Database",
        "DatabaseTransaction",
        "IDENTITY_DATABASE",
        "createDatabase",
      ],
      "schema.ts": Object.keys(schemaTableOwners),
    },
    root: "database",
    tableOwners: { "schema.ts": schemaTableOwners },
  },
  {
    files: {
      "iam.module.ts": "wiring",
      "public.ts": "contract",
    },
    name: "iam",
    providerExports: { IamModule: [] },
    publicFiles: { "public.ts": ["IamModule"] },
    root: "modules/iam",
  },
  {
    files: {
      "authentication.module.ts": "wiring",
      "email-message.contract.ts": "transport",
      "identity-session-reader.port.ts": "read-port",
      "identity-sessions.port.ts": "port",
      "integrations/better-auth/auth-http.ts": "integration",
      "integrations/better-auth/better-auth.service.ts": "integration",
      "integrations/better-auth/drizzle-security.repository.ts": "repository",
      "integrations/better-auth/provider-notification-verifier.ts":
        "integration",
      "integrations/better-auth/provider-notifications.ts": "integration",
      "integrations/better-auth/security-policy.ts": "integration",
      "integrations/better-auth/sessions.ts": "integration",
      "integrations/email/http-email.delivery.ts": "integration",
      "public.ts": "contract",
      "sign-in-methods.ts": "model",
    },
    name: "authentication",
    providerExports: {
      AuthenticationModule: ["IdentitySessionReader", "IdentitySessions"],
    },
    publicFiles: {
      "authentication.module.ts": ["AuthenticationModule"],
      "email-message.contract.ts": ["EmailMessage", "emailMessageSchema"],
      "public.ts": [
        "IdentitySessionReader",
        "IdentitySessions",
        "VerifiedIdentity",
      ],
    },
    root: "modules/iam/authentication",
  },
  {
    files: {
      "account-access-error.ts": "model",
      "account-admission.guard.ts": "transport",
      "account-reader.port.ts": "read-port",
      "account-repository.port.ts": "port",
      "accounts.controller.ts": "transport",
      "accounts.module.ts": "wiring",
      "admitted-account.ts": "model",
      "commands/resolve-account.command.ts": "cqrs-message",
      "commands/resolve-account.handler.ts": "handler",
      "current-account.ts": "model",
      "drizzle-account.repository.ts": "repository",
      "gloups-account.ts": "model",
      "lock-account-owner.ts": "repository",
      "public.ts": "contract",
      "queries/get-current-account.handler.ts": "query-handler",
      "queries/get-current-account.query.ts": "cqrs-message",
      "queries/get-existing-account.handler.ts": "query-handler",
      "queries/get-existing-account.query.ts": "cqrs-message",
    },
    name: "accounts",
    providerExports: { AccountsModule: ["AccountAdmissionGuard"] },
    publicFiles: {
      "accounts.module.ts": ["AccountsModule"],
      "lock-account-owner.ts": ["lockAccountOwner"],
      "public.ts": [
        "AccountAccessError",
        "AccountOwner",
        "AccountAdmissionGuard",
        "AccountRequest",
        "accountOwner",
        "ExistingAccountOnly",
      ],
    },
    root: "modules/iam/accounts",
  },
  {
    files: {
      "application/commands/apply-companion.command.ts": "cqrs-message",
      "application/commands/apply-companion.handler.ts": "handler",
      "application/commands/change-apple-health.command.ts": "cqrs-message",
      "application/commands/change-apple-health.handler.ts": "handler",
      "application/commands/change-conversation.command.ts": "cqrs-message",
      "application/commands/change-conversation.handler.ts": "handler",
      "application/commands/change-sharing.command.ts": "cqrs-message",
      "application/commands/change-sharing.handler.ts": "handler",
      "application/commands/generate-brief.command.ts": "cqrs-message",
      "application/commands/generate-brief.handler.ts": "handler",
      "application/companion-command.ts": "message",
      "application/ports/brief-provider.port.ts": "port",
      "application/ports/companion-reader.port.ts": "read-port",
      "application/ports/companion-writer.port.ts": "port",
      "application/queries/get-apple-health-connection.handler.ts":
        "query-handler",
      "application/queries/get-apple-health-connection.query.ts":
        "cqrs-message",
      "application/queries/get-apple-health-movement.handler.ts":
        "query-handler",
      "application/queries/get-apple-health-movement.query.ts": "cqrs-message",
      "application/queries/get-apple-health-sleep.handler.ts": "query-handler",
      "application/queries/get-apple-health-sleep.query.ts": "cqrs-message",
      "application/queries/get-apple-health-status.handler.ts": "query-handler",
      "application/queries/get-apple-health-status.query.ts": "cqrs-message",
      "application/queries/get-brief.handler.ts": "query-handler",
      "application/queries/get-brief.query.ts": "cqrs-message",
      "application/queries/get-companion-command.handler.ts": "query-handler",
      "application/queries/get-companion-command.query.ts": "cqrs-message",
      "application/queries/get-companion-day.handler.ts": "query-handler",
      "application/queries/get-companion-day.query.ts": "cqrs-message",
      "application/queries/get-companion-settings.handler.ts": "query-handler",
      "application/queries/get-companion-settings.query.ts": "cqrs-message",
      "application/queries/get-conversation.handler.ts": "query-handler",
      "application/queries/get-conversation.query.ts": "cqrs-message",
      "application/queries/get-daily-context.handler.ts": "query-handler",
      "application/queries/get-daily-context.query.ts": "cqrs-message",
      "application/queries/get-daily-history.handler.ts": "query-handler",
      "application/queries/get-daily-history.query.ts": "cqrs-message",
      "application/queries/get-inference-context.handler.ts": "query-handler",
      "application/queries/get-inference-context.query.ts": "cqrs-message",
      "application/queries/get-meal-day.handler.ts": "query-handler",
      "application/queries/get-meal-day.query.ts": "cqrs-message",
      "application/queries/get-sharing.handler.ts": "query-handler",
      "application/queries/get-sharing.query.ts": "cqrs-message",
      "application/run-inference-provider.ts": "operation",
      "companion.module.ts": "wiring",
      "domain/apple-health-movement.ts": "model",
      "domain/apple-health-observation.ts": "model",
      "domain/apple-health-sleep.ts": "model",
      "domain/apple-health-sync.ts": "model",
      "domain/apple-health-workouts.ts": "model",
      "domain/companion-error.ts": "model",
      "domain/companion-sharing.ts": "model",
      "domain/companion-transitions.ts": "model",
      "domain/companion.ts": "model",
      "domain/daily-context.ts": "model",
      "domain/daily-history.ts": "model",
      "domain/inference-brief.ts": "model",
      "domain/inference-context.ts": "model",
      "domain/inference-conversation.ts": "model",
      "domain/meal-nutrition.ts": "model",
      "domain/meal.ts": "model",
      "domain/observation-time.ts": "model",
      "http/apple-health-json.ts": "transport",
      "http/apple-health.controller.ts": "transport",
      "http/companion-inference.controller.ts": "transport",
      "http/companion-json.ts": "transport",
      "http/companion-sharing.controller.ts": "transport",
      "http/companion.controller.ts": "transport",
      "integrations/synthetic-brief.provider.ts": "integration",
      "persistence/drizzle-apple-health.store.ts": "repository",
      "persistence/drizzle-companion-sharing.store.ts": "repository",
      "persistence/drizzle-companion.repository.ts": "repository",
      "persistence/drizzle-conversation.store.ts": "repository",
      "persistence/drizzle-inference-budget.store.ts": "repository",
      "public.ts": "contract",
    },
    name: "companion",
    providerExports: { CompanionModule: [] },
    publicFiles: {
      "companion.module.ts": ["CompanionModule"],
      "public.ts": ["CompanionError"],
    },
    root: "modules/companion",
  },
];
