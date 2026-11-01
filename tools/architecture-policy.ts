export type SourceRole =
  | "configuration"
  | "contract"
  | "handler"
  | "integration"
  | "message"
  | "model"
  | "operation"
  | "port"
  | "query"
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
}

/** File responsibilities are explicit; changing a directory name never grants access. */
export const apiFeatures: readonly FeaturePolicy[] = [
  {
    files: {
      "api-config.module.ts": "wiring",
      "app.module.ts": "wiring",
      "config.ts": "configuration",
      "health.controller.ts": "transport",
      "http-errors.filter.ts": "transport",
      "main.ts": "wiring",
      "migrate.ts": "wiring",
      "public-route.decorator.ts": "transport",
    },
    frameworkModules: { "@nestjs/cqrs": ["CqrsModule"] },
    name: "api",
    providerExports: { ApiConfigModule: ["ApiConfig"], AppModule: [] },
    publicFiles: {
      "api-config.module.ts": ["ApiConfigModule"],
      "config.ts": ["ApiConfig", "readConfig"],
    },
    root: ".",
  },
  {
    files: {
      "api-metrics.middleware.ts": "transport",
      "api-metrics.ts": "integration",
      "http-metrics.port.ts": "transport",
      "observability.module.ts": "wiring",
      "public.ts": "contract",
    },
    name: "observability",
    providerExports: { ObservabilityModule: [] },
    publicFiles: { "public.ts": ["ObservabilityModule"] },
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
    providerExports: { DatabaseModule: ["DATABASE_READY"] },
    publicFiles: {
      "database-readiness.port.ts": ["DATABASE_READY"],
      "database.module.ts": ["DatabaseModule"],
      "public.ts": [
        "Database",
        "IDENTITY_DATABASE",
        "authSchema",
        "createDatabase",
        "gloupsAccount",
      ],
    },
    root: "database",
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
      "authentication-http.port.ts": "transport",
      "authentication.middleware.ts": "transport",
      "authentication.module.ts": "wiring",
      "email-message.contract.ts": "transport",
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
      AuthenticationModule: ["IdentitySessions"],
    },
    publicFiles: {
      "authentication.module.ts": ["AuthenticationModule"],
      "email-message.contract.ts": ["EmailMessage", "emailMessageSchema"],
      "public.ts": ["IdentitySessions", "VerifiedIdentity"],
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
      "commands/resolve-account.command.ts": "message",
      "commands/resolve-account.handler.ts": "handler",
      "commands/resolve-account.service.ts": "operation",
      "current-account.ts": "model",
      "drizzle-account.repository.ts": "repository",
      "gloups-account.ts": "model",
      "public.ts": "contract",
      "queries/get-current-account.handler.ts": "handler",
      "queries/get-current-account.query.ts": "message",
      "queries/get-current-account.service.ts": "query",
    },
    name: "accounts",
    providerExports: { AccountsModule: [] },
    publicFiles: {
      "accounts.module.ts": ["AccountsModule"],
      "public.ts": ["AccountAccessError"],
    },
    root: "modules/iam/accounts",
  },
];
