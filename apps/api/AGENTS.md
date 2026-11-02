# API

Applies to `apps/api`. Follow the root guidance as well. Run commands below from
the repository root.

Use the pinned official Nest CLI through `bun run api:nest` for schematics.
Preview generation with `--dry-run` and register generated source files in the
architecture policy. `api:build` runs the CLI's TypeScript builder through Vite
Task, then rewrites emitted aliases for Node ESM. Keep the shared Oxlint/Oxfmt
checks; the API does not use a Nest-specific community ESLint plugin.

## Feature organization and imports

- Organize business capabilities under `src/modules`, using familiar Nest
  component names. Keep small features flat; add `commands`, `queries`,
  `controllers`, `guards`, `services`, `integrations`, or `workers` folders when
  navigation benefits. Do not repeat architectural-layer folders or create
  modules solely to register a layer. A submodule must own a capability or isolate
  a runtime. Keep HTTP and worker entry points separate when both exist.
- Use extensionless feature aliases for application and application-test imports,
  such as `@accounts/commands/resolve-account.service`, `@authentication/public`,
  and `@database/public`. Keep root test aliases in `tsconfig.paths.json` aligned
  with `apps/api/tsconfig.json`. TypeScript checks source paths; `tsc-alias`
  rewrites emitted JavaScript and declaration imports for Node ESM. Do not add
  `.js` suffixes or parent-directory chains to authored application imports.
  Generated vendor sources retain their generator's conventions.
- Cross-feature imports use explicit public contracts. Export only the TypeScript
  contracts and Nest provider tokens consumers need; keep SDK engines private.
  Aliases still obey public contracts and dependency checks. Keep source imports
  and Nest module dependencies acyclic; do not use `forwardRef` to bypass this.
- Register each new source file's feature and responsibility in
  [the architecture policy](../../tools/architecture-policy.ts). Responsibilities
  are explicit, not inferred from folders or filenames. Update public contracts,
  permitted Nest exports, and approved external framework modules deliberately.

## Plain business logic and CQRS

- Business models, repository/session ports, and operations designated as plain
  stay independent of Nest, transport contracts, Drizzle, and provider SDKs.
  Construct plain services with factory providers in their owning feature module.
  Controllers, guards, and pipes handle transport/admission; services coordinate
  operations; models own invariants; repositories and integrations own external
  details. Better Auth owns authentication mechanics; Gloups owns account identity,
  ownership, and lifecycle rules.
- Use Nest CQRS for Gloups-owned commands and queries. Register
  `CqrsModule.forRoot()` once in the application entry point. Messages remain plain
  classes. Decorated handlers are thin Nest adapters delegating to plain services
  constructed by feature factories; handlers cannot access repositories or
  integrations directly.
- Commands change state. Query services depend only on models, messages, other
  read operations, and read ports. They must not import write ports, mutating
  operations, ORM clients, or buses. Keep read/write interfaces distinct even when
  one repository and database implement both. Add events or sagas when a
  capability needs them.

## Account admission and security

Declare account admission with `@UseGuards(AccountAdmissionGuard)`. Preserve this
sequence:

1. The guard rejects reserved own query keys before Nest can remove them, then
   invokes `StandardSchemaValidationPipe` with `accountQuerySchema` before
   dispatching `ResolveAccountCommand` to verify the session and ensure its
   Gloups account exists. Nest runs guards before parameter pipes, so a route's
   `@Query({ schema })` validation alone cannot protect the provisioning command.
2. The guard attaches the verified identity and admitted account owner to the
   request using a private symbol. Product controllers obtain the owner through
   `accountOwner` from `@accounts/public` rather than accepting a supplied owner.
3. The controller dispatches `GetCurrentAccountQuery` with the admitted identity
   and fails closed without it. Preserve first-access provisioning explicitly;
   queries never create missing accounts.

Keep Better Auth's HTTP protocol within its integration. Declare intentionally
anonymous readiness with `@Public()`; account admission remains guarded.

Modules that use the exported admission guard provide
`StandardSchemaValidationPipe` locally. Nest creates route guard dependencies in
the controller's module, separately from the global parameter pipe. The real
application admission test checks this provider graph.

## HTTP schemas

- Register Nest's built-in `StandardSchemaValidationPipe` as `APP_PIPE` and
  `StandardSchemaSerializerInterceptor` as `APP_INTERCEPTOR` in `AppModule` so
  production and testing applications receive the same transport boundary.
  Attach the existing shared Zod schemas with parameter `schema` metadata and
  `@SerializeOptions({ schema })`; keep the contracts and generated client as
  the source of the public HTTP shapes.
- Account output keeps a broad container check before native serialization:
  Nest's interceptor bypasses primitives, null and streamable files, and treats
  arrays as collections. Strict account field validation belongs to the native
  interceptor using `accountViewSchema`. Readiness uses its private response
  schema without adding a shared SDK endpoint.
- The error filter maps native bad-request failures to `400 INVALID_REQUEST`.
  Invalid server responses remain sanitized `503 SERVICE_UNAVAILABLE`; do not
  expose schema issues or response values. Direct error responses still use
  `apiErrorSchema`. Better Auth middleware, configuration, provider payloads and
  email delivery retain validation at their own boundaries.
- Register `httpErrors` once through `APP_FILTER` in `AppModule`. Use the shared
  HTTP application options and setup in production and disposable test servers:
  reject duplicate controller routes, apply native security headers before other
  middleware, and keep `Cache-Control: no-store`. HSTS and CSP request upgrading
  are enabled only in production so local HTTP browser flows remain usable.

## Nest modules and runtime ownership

- Use static `@Module` imports for the fixed capability graph. Dynamic modules
  express actual registration options, such as `DrizzleModule.forRootAsync()` and
  `CqrsModule.forRoot()`; do not pass configured modules through feature factories.
- `ApiConfigModule` provides validated configuration once per application through
  the plain `ApiConfig` contract. Plain abstract classes can serve as typed
  provider tokens without introducing Nest into business ports.
- Authentication registers its existing HTTP provider's bound handler as Nest
  middleware and keeps the handler private;
  only its session contract is exported to accounts.
- Authentication runtime adapters are injectable providers. `BetterAuthService`
  owns one SDK instance per Nest application and awaits initialization in
  `onModuleInit`. HTTP and session adapters share it through constructor injection;
  bind their contracts with `useExisting`. Tests replace providers through Nest
  overrides and keep the shared SDK instance.
- The shared HTTP setup registers `OperationalTelemetry.observe` through the
  native Node adapter's request hook before routing. Keep the native security
  hook and CORS middleware, one registry, and one loopback listener per application;
  raw response completion covers malformed targets, preflight, Better Auth, and
  unmatched routes.
  Keep server-generated request IDs and privacy-filtered logs and spans within
  this request context; never record raw URLs, headers, bodies, or exception text.
- `ApiLogger` extends Nest's `ConsoleLogger` and accepts only the fixed scalar
  operational schema. Preserve the collector's top-level JSON fields and safe
  marker; framework free text must never be printed. Accumulate request failures
  and dependency outcomes into one final wide event; keep explicit standalone
  failure and dependency events outside requests. Suppress successful readiness
  logs. Tail sampling keeps failures, aborts, and slow requests, then samples
  successful requests. `LOG_LEVEL` controls Nest severity filtering and defaults
  to `log`, with debug and verbose disabled. See
  [logging policy](../../docs/observability.md#api-logging) for configuration and
  privacy constraints.
- `PostHogTelemetry` owns one optional, bounded client per Nest application and
  mirrors sanitized operational events independently of Nest severity filtering.
  Preserve anonymous request/event IDs, disabled GeoIP/person profiles, mobile
  source timestamps and isolated SDK context. PostHog failures must not change
  API outcomes or print SDK exception/response text. Configure the complete
  environment pair described in [PostHog context](../../docs/posthog.md).

## Database lifecycle and migrations

- The official `@nestjs/drizzle` integration registers a framework-global database
  token. Only repositories, integrations, and approved wiring may import its
  decorators or resolve that token. Controllers, guards, and business services use
  owned ports.
- Register the named identity database through `DrizzleModule.forRootAsync()` so
  each Nest application owns its pool. The Nest adapter closes connections on
  application shutdown. Do not create a shared database instance outside Nest and
  pass it into `forRoot()`.
- Database readiness runs during module initialization before HTTP listening and
  remains a live query for `/healthz`. The standalone migration entry point owns
  and closes its own short-lived client.
- The rate-limit table has real creation/update audit columns in addition to the
  vendor-owned `lastRequest` window timestamp. Schema changes require additive
  migrations and Army persistence checks.

## Validation

| Change                                                                    | Root command                 |
| ------------------------------------------------------------------------- | ---------------------------- |
| Compile API and rewrite emitted aliases                                   | `bun run api:build`          |
| TypeScript changes                                                        | `bun run typecheck`          |
| Feature files, imports, exports, or wiring                                | `bun run check:boundaries`   |
| Operational telemetry, correlation, or bounded metrics                    | `bun run test:observability` |
| Commands, queries, or bus wiring                                          | `bun run test:cqrs`          |
| HTTP, authentication, providers, persistence, or organizational refactors | `bun run test:api`           |
| Any Nest changes                                                          | `bun run check`              |
| Controller routes or admission metadata                                   | `bun run test:admission`     |
| HTTP bootstrap options, headers, or route conflicts                       | `bun run test:http`          |

`check:boundaries` checks the explicit policy and its regression fixtures in CI.
`test:cqrs` exercises real compiled Nest buses with isolated business ports.
`test:admission` discovers the actual application's HTTP handlers through Nest
and requires admission guards or explicit public-route metadata.

API acceptance uses Army `e2e`: engine-free targets, `fetch`, schema/value
matchers, and a serial group with disposable PostgreSQL/API fixtures. Keep Node's
test runner for unit and architecture checks; do not put API acceptance tests
under it. See [acceptance guidance](../../e2e/AGENTS.md) for shared test conventions
and mobile journeys.

During organizational refactors, preserve HTTP contracts, authentication policy,
SQL migrations, provider behavior, and readiness semantics. Keep unrelated fixes
separate and rerun the existing acceptance journeys.
