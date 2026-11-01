# API

Applies to `apps/api`. Follow the root guidance as well. Run commands below from
the repository root.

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

1. The guard validates HTTP query input before dispatching `ResolveAccountCommand`
   to verify the session and ensure its Gloups account exists. Nest runs guards
   before parameter pipes, so validation must precede the provisioning command.
2. The guard attaches the verified identity to the request using a private symbol.
3. The controller dispatches `GetCurrentAccountQuery` with the admitted identity
   and fails closed without it. Preserve first-access provisioning explicitly;
   queries never create missing accounts.

Keep Better Auth's HTTP protocol within its integration. Declare intentionally
anonymous readiness with `@Public()`; account admission remains guarded.

## Nest modules and runtime ownership

- Use static `@Module` imports for the fixed capability graph. Dynamic modules
  express actual registration options, such as `DrizzleModule.forRootAsync()` and
  `CqrsModule.forRoot()`; do not pass configured modules through feature factories.
- `ApiConfigModule` provides validated configuration once per application through
  the plain `ApiConfig` contract. Plain abstract classes can serve as typed
  provider tokens without introducing Nest into business ports.
- Authentication owns its Nest middleware and keeps the HTTP handler private;
  only its session contract is exported to accounts.
- Authentication runtime adapters are injectable providers. `BetterAuthService`
  owns one SDK instance per Nest application and awaits initialization in
  `onModuleInit`. HTTP and session adapters share it through constructor injection;
  bind their contracts with `useExisting`. Tests replace providers through Nest
  overrides and keep the shared SDK instance.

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
| Commands, queries, or bus wiring                                          | `bun run test:cqrs`          |
| Operational logging, failure classification, or telemetry sanitization    | `bun run test:observability` |
| HTTP, authentication, providers, persistence, or organizational refactors | `bun run test:api`           |
| Any Nest changes                                                          | `bun run check:nest`         |

`check:boundaries` checks the explicit policy and its regression fixtures in CI.
`test:cqrs` exercises real compiled Nest buses with isolated business ports.

API acceptance uses Army `e2e`: engine-free targets, `fetch`, schema/value
matchers, and a serial group with disposable PostgreSQL/API fixtures. Keep Node's
test runner for unit and architecture checks; do not put API acceptance tests
under it. See [acceptance guidance](../../e2e/AGENTS.md) for shared test conventions
and mobile journeys.

During organizational refactors, preserve HTTP contracts, authentication policy,
SQL migrations, provider behavior, and readiness semantics. Keep unrelated fixes
separate and rerun the existing acceptance journeys.

The pinned Nest doctor scans the whole project without inspecting Git history.
The commit hook and CI require 100/100, zero findings at every severity, and zero
rule failures. Never add doctor suppression directives, disable rules/categories,
or narrow coverage through configuration; the gate rejects these bypasses across
current repository files, including documentation. Additive custom rules are
allowed.
