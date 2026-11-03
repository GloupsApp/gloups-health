# API architecture

NestJS composes the application. Domain-driven design groups code by
business capability. Onion architecture keeps source dependencies pointing
inward, from Nest and infrastructure adapters toward business policy.

## Domain boundaries

| Capability     | Owns                                                                     | Start in                                                     |
| -------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| Authentication | Better Auth integration, verified identity, linked sign-in methods       | [Authentication](../apps/api/src/modules/iam/authentication) |
| Accounts       | The stable Gloups account binding used for data ownership                | [Accounts](../apps/api/src/modules/iam/accounts)             |
| Companion      | Wellness focus, storage decisions, daily check-ins, and command receipts | [Companion](../apps/api/src/modules/companion)               |
| Observability  | Request metrics, safe logs and traces, and mobile event ingress          | [Observability](../apps/api/src/modules/observability)       |

Authentication and Accounts share the identity and access context. Accounts
consumes the owned `IdentitySessions` contract. `BetterAuthSessions` translates
vendor sessions into `VerifiedIdentity`. The authentication identity holds the
email, verification status, and linked sign-in methods. A unique database
constraint and conflict-safe provisioning bind each identity to one Gloups
account. That account owns the person's data and stays stable when sign-in
methods change.

The plain sign-in methods model owns availability and last-method protection.
A password credential is available if it has a password. A linked Apple or
Google method can stay linked after provider revocation. Restoring access
requires newer authorization and re-enabling any disabled provider identity.
Unlinking removes a method and requires another available method. The SQL
adapter locks the identity row before reading methods and evaluating the rule.
Removal, session invalidation, and reset-token deletion commit together. That
lock stops two concurrent requests from each removing the other's fallback
method.

Companion uses the admitted account owner. One owner-scoped transaction
serializes mutations, checks revisions, and stores the command receipt with
the write. Reusing a request ID with the same command reconciles against
current state and visibility. Reusing it with a different command fails.
The storage decision records whether the person allowed health record storage
and which version of the wording they saw. Creating or editing a check-in
requires storage permission. Turning storage off hides the contents of retained
check-ins. A separate removal command remains available while storage is off.
For a daily check-in, `observedAt` records when the ratings describe how the
person felt, and `recordedAt` records when Gloups first saved the check-in.
The [Companion glossary](../GLOSSARY.md) defines the terms used by the product.

Companion's [domain folder](../apps/api/src/modules/companion/domain) groups
business rules and values. The HTTP adapter validates the command shape and
constructs `CheckInObservationTime` before dispatch. The domain factory checks
that the instant falls on the selected date in the original time zone. The
repository restores saved observations using their original date, instant, and
zone, so a change in time zone rules cannot move an existing check-in to another
day. The [command service](../apps/api/src/modules/companion/apply-companion.service.ts)
coordinates the domain and the writer port.

## How Nest composes the onion

| Layer                                                       | Responsibility                                                              |
| ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| Models, messages, and ports                                 | Own business language, invariants, and the operations adapters must provide |
| Plain command and query services                            | Coordinate models and ports. Queries use read ports                         |
| Nest controllers, guards, pipes, interceptors, and handlers | Admit requests, validate and serialize HTTP data, and dispatch operations   |
| Repositories and SDK integrations                           | Translate between domain contracts and SQL or provider protocols            |
| Feature modules and bootstrap                               | Select adapters, construct plain services, and manage runtime lifecycle     |

Feature modules encapsulate their providers. Factory providers construct
plain services. `useExisting` binds an owned port to an existing adapter.
The application registers `CqrsModule.forRoot()` once. Command and query
handlers delegate to plain services. Add domain events or sagas when a real
workflow needs another capability to react. See the official Nest guides
for [modules](https://docs.nestjs.com/modules),
[providers](https://docs.nestjs.com/fundamentals/custom-providers), and
[CQRS](https://docs.nestjs.com/recipes/cqrs).

`ApiConfigModule` validates configuration for each application.
`DrizzleModule.forRootAsync()` owns the named database pool. The
architecture policy restricts access to the global Drizzle token to
adapters and approved wiring. The standalone migrator owns a separate
client. Startup and `/healthz` check database readiness.

The shared client uses explicit table references. The architecture policy
assigns each migration schema export to a feature and checks which adapters
can import it. Companion calls the Accounts lock helper with its current
transaction so the account row stays locked through the Companion operation.

## How a protected request runs

1. `AccountAdmissionGuard` rejects reserved own query keys before Nest can
   sanitize them. It runs the shared query schema before dispatching
   `ResolveAccountCommand`. Nest guards run before parameter pipes.
2. The command verifies the session and email and provisions the account
   binding on first access. The guard attaches the admitted identity and
   account owner to the request using a private symbol.
3. The controller uses the admitted context. `GetCurrentAccountQuery`
   reads through `AccountReader`. Companion takes its owner from
   `accountOwner`, even when the request supplies a date or command ID.
4. The global Standard Schema serializer validates the response. The
   account controller checks the response container first because the
   native serializer skips some values and treats arrays as collections.

The global pipe, serializer, and error filter run in production and test
applications. Native validation failures return `400 INVALID_REQUEST`.
Invalid server output returns a sanitized `503 SERVICE_UNAVAILABLE`.
Better Auth's middleware owns its HTTP protocol. The public `/healthz`
route uses a private response schema.

The [contracts workspace](../packages/contracts/AGENTS.md) owns shared Zod
schemas and generates the OpenAPI document and SDK. Its feature clients
validate success and error responses, including empty results.

## How the repository checks boundaries

[The architecture policy](../tools/architecture-policy.ts) assigns each
source file a feature and a role, including allowed imports and exports.
`bun run check:boundaries` checks inward dependencies, public contracts,
read-only query dependencies, and acyclic imports and Nest modules.
`bun run test:cqrs` exercises compiled Nest buses. `bun run test:api`
exercises admission, identity isolation, and persistence with disposable
PostgreSQL. See the [API change guide](../apps/api/AGENTS.md).
