# API

Use NestJS for composition, transport, and lifecycle. Organize the API around
business capabilities and keep dependencies pointing inward. See the
[architecture guide](../../docs/api-architecture.md) for the domain map and
examples.

## Add or change a capability

- Put capabilities under `src/modules`. Keep small modules flat and group
  files by role when it helps navigation. Use Nest modules to own a capability
  or isolate a runtime. Keep HTTP and worker entry points separate.
- Keep domain models, plain application types, and owned ports independent of
  Nest, HTTP schemas, Drizzle, and vendor SDKs. Put business rules in the
  domain, orchestration in the application, and SQL and provider protocols
  in adapters.
- Use Nest CQRS for Gloups commands and queries. Register `CqrsModule.forRoot()`
  once in `AppModule`. Use typed `Command` and `Query` classes for Nest dispatch.
  Let handlers coordinate the domain and owned ports directly. Extract a plain
  service when callers outside Nest also need the use case. Query handlers use
  read ports and cannot depend on write ports, ORM clients, or buses. Use
  [Companion](src/modules/companion) as the example.
- Use static module imports for fixed capabilities. Use dynamic registration
  for actual options such as `DrizzleModule.forRootAsync()`. Bind ports to
  existing adapter instances with `useExisting`. Keep module and source
  dependencies acyclic and resolve cycles at the boundary.
- Use extensionless feature aliases such as `@accounts/public`. Expose only
  the contracts and Nest tokens another feature needs. Keep
  [API paths](tsconfig.json) and [root test paths](../../tsconfig.paths.json)
  aligned. The Nest CLI and `tsc-alias` produce Node ESM.
- Register each new source file and its role in the
  [architecture policy](../../tools/architecture-policy.ts). Review any new
  public symbols, provider exports, or framework imports there.
- Use the pinned CLI through `bun run api:nest`. Preview schematics with
  `--dry-run` and apply these rules to generated source.

## Preserve HTTP and storage boundaries

- Declare account admission with `@UseGuards(AccountAdmissionGuard)` and
  intentionally anonymous readiness with `@Public()`. Guard consumers provide
  `StandardSchemaValidationPipe` in their own module.
- Keep the guard sequence. Reject reserved own query keys, run
  `accountQuerySchema` through the native pipe, then dispatch
  `ResolveAccountCommand`. Nest runs guards before parameter pipes.
  Use `accountOwner` from `@accounts/public` in product controllers. Use the
  admitted identity for `GetCurrentAccountQuery`. Fail closed if admission
  data is missing.
- Register the native Standard Schema pipe and serializer and the `httpErrors`
  filter in `AppModule`. Attach shared Zod contracts through parameter and
  `@SerializeOptions({ schema })` metadata. Keep the account output container
  check and the private readiness schema. Preserve `400 INVALID_REQUEST`
  for invalid input and sanitized `503 SERVICE_UNAVAILABLE` for invalid output.
  Validate direct error responses with `apiErrorSchema`.
- Share the HTTP setup between production and tests. Reject duplicate routes,
  apply security headers before middleware, keep `Cache-Control: no-store`,
  and enable HSTS and CSP request upgrades only in production.
- Keep Companion commands on the bounded JSON reader. It checks media type,
  byte size, and read time before dispatch.
- Keep Better Auth's HTTP protocol and SDK instance inside authentication.
  Initialize the per-app instance in `onModuleInit`. Share it through
  injected adapters and use Nest provider overrides in tests.
- Keep one named Drizzle pool per Nest application. Limit the global database
  token to repositories, integrations, and approved wiring. Check readiness
  before listening and on every `/healthz`. Let Nest close its pool and let the
  standalone migrator own and close its own client.
- Use additive migrations and exercise them against existing rows. Keep the
  rate-limit audit columns separate from Better Auth's `lastRequest` window.
  Preserve Companion's owner lock and check storage permission and revisions
  in the same transaction as the mutation and command receipt.

## Preserve telemetry

Observe raw HTTP response completion through the Node adapter hook, including
Better Auth, preflight, malformed requests, and unmatched routes. Keep one
private metrics listener and registry per application. Keep the logger's safe
scalar schema and collector marker. Use server-generated correlation IDs.
Maintain independent, bounded PostHog delivery. See the
[logging and privacy rules](../../docs/observability.md#api-logging) and
[PostHog configuration](../../docs/posthog.md#configuration).

## Choose checks

| Change                                | Root command                 |
| ------------------------------------- | ---------------------------- |
| Nest build and emitted aliases        | `bun run api:build`          |
| Features, imports, exports, providers | `bun run check:boundaries`   |
| Commands, queries, and bus wiring     | `bun run test:cqrs`          |
| Controller admission                  | `bun run test:admission`     |
| HTTP setup and headers                | `bun run test:http`          |
| Telemetry and privacy                 | `bun run test:observability` |
| HTTP, providers, and persistence      | `bun run test:api`           |

Use [Army acceptance tests](../../e2e/AGENTS.md) with disposable PostgreSQL
for behavior that crosses the HTTP or persistence boundary.
