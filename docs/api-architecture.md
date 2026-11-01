# API domain and dependency boundaries

The API currently implements identity and access. Its business code stays independent of Nest, Better Auth, HTTP contracts and Drizzle. The architecture review identified sign-in method availability and last-method protection duplicated inside the SQL adapter; these rules belong in the plain authentication model. The rest of the current capability already has explicit inward dependencies.

## Domain boundaries

Identity and access is the current bounded context. Authentication and accounts are capabilities within it, with different models and narrow contracts. Their vocabulary is recorded in the [glossary](../GLOSSARY.md).

```mermaid
flowchart LR
    Providers[Apple and Google] --> Authentication
    BetterAuth[Better Auth] --> Authentication
    Authentication -->|IdentitySessions and VerifiedIdentity| Accounts
    Accounts -->|CurrentAccount| HTTP[Account HTTP response]
```

The arrows show information flow. Source dependencies are checked separately: accounts imports the owned authentication contract, never its SDK engine, provider profile or database rows. `BetterAuthSessions` translates a vendor session into `VerifiedIdentity`. Provider notification adapters verify and translate provider messages before updating local state.

Authentication is a generic subdomain implemented with Better Auth and small Gloups policies. The Gloups account binding supports data ownership. The health and coaching capabilities discussed in the architecture research are future product domains; their aggregates and events should follow their actual business rules when implemented.

## Applying DDD

The [DDD guidance](https://raw.githubusercontent.com/wondelai/skills/refs/heads/main/domain-driven-design/SKILL.md) makes business language, invariants and consistency boundaries the organizing concerns. Applied here:

| Concept                 | Current implementation and rule                                                                                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication identity | Owns its linked methods; email matching never merges identities.                                                                                                                        |
| Gloups account          | A small immutable identity binding. References authentication by ID; a unique constraint guarantees one binding per identity.                                                           |
| Sign-in methods         | A plain model determines availability and whether unlinking leaves another available method. Both listing and removal use that policy.                                                  |
| Provider access         | Unsupported providers are unavailable. Revoked authorization requires a strictly newer whole-second timestamp; disabled access remains unavailable.                                     |
| Consistency             | Method removal locks the identity row, rechecks the session, reads methods and revocations, evaluates the policy, and deletes the method, sessions and reset tokens in one transaction. |
| Repository boundary     | SQL adapters map stored facts to owned models. Ports expose operations and results without query builders or SDK types.                                                                 |

The lock must cover the decision as well as the write. Moving the check before the transaction would let simultaneous removals each observe an alternative method and remove both. This is immediate consistency within one identity's access boundary.

The account binding has no mutable lifecycle requiring a richer entity. No current operation needs cross-aggregate event delivery. Introduce events when another capability must react to a business fact, with an explicit delivery/retry guarantee where required.

## Applying onion architecture through Nest

The [clean architecture guidance](https://raw.githubusercontent.com/wondelai/skills/c172996495bed0fcd26896a9416b2093fd7073f0/clean-architecture/SKILL.md) requires source dependencies to point toward business policy. Directory names do not establish that direction; imports and construction do.

| Responsibility                  | Owns                                                                     | May depend on                                           |
| ------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------- |
| Plain models                    | Identity facts, sign-in availability, unlink invariants                  | Owned plain contracts and models                        |
| Plain operations                | Session admission, account resolution, account reads                     | Models and owned ports; queries receive only read ports |
| Nest handlers and HTTP adapters | Dispatch, input validation, request identity, response/error translation | Plain messages, operations and contracts                |
| Repositories and integrations   | SQL, locks, SDK calls, provider protocol translation                     | Inner contracts and models plus external libraries      |
| Feature modules and bootstrap   | Concrete provider selection and lifecycle                                | All components needed for composition                   |

Nest [feature modules](https://docs.nestjs.com/modules) encapsulate capabilities. Narrow exports preserve the same boundaries at runtime. [Factory providers](https://docs.nestjs.com/fundamentals/custom-providers) construct plain services, and `useExisting` binds ports to the application's existing adapter instances. Models need no Nest decorators.

The [CQRS integration](https://docs.nestjs.com/recipes/cqrs) registers once at the root. Thin handlers delegate to plain operations. `ResolveAccountCommand` verifies and provisions; `GetCurrentAccountQuery` only reads. HTTP admission invokes Nest's `StandardSchemaValidationPipe` with the shared account query schema before dispatching the provisioning command, because guards run before parameter pipes. It rejects reserved own query keys before the native pipe's prototype-key sanitization can erase forbidden input. Better Auth retains ownership of its authentication protocol.

`AppModule` registers the built-in Standard Schema validation pipe and serializer as global providers, so normal bootstrap and testing applications use the same transport behavior. The account route declares its query and response Zod schemas through Nest metadata. The controller retains only a response-container check because the native serializer skips primitives, null and streamable files and treats arrays as collections; strict field validation runs through `accountViewSchema` in the interceptor. Readiness has a private response schema. Native request failures map to the existing `400 INVALID_REQUEST` envelope, while invalid server responses map to sanitized `503 SERVICE_UNAVAILABLE`. Direct error responses still validate against `apiErrorSchema`. Shared contracts, generated SDK behavior and vendor-owned validation remain unchanged.

Nest lifecycle hooks await SDK and database initialization before listening. The application owns its connection pool and shutdown hooks; the standalone migration process owns a separate short-lived connection. Readiness remains a live database check.

`AppModule` also registers `HttpErrors` through Nest's `APP_FILTER` token. The shared HTTP setup rejects duplicate controller routes at startup and applies Nest's native security headers before middleware, including Better Auth responses, while preserving `Cache-Control: no-store`. HSTS and CSP request upgrading apply only in production. The default CSP supports the current auth redirects and error-page styles without permitting inline scripts.

Authentication and observability register bound methods on their existing injectable providers directly as middleware. This keeps provider overrides effective and gives each application one authentication engine, metrics registry and private loopback metrics listener, without forwarding wrappers or private callback tokens. Metrics still observe raw response completion, including middleware responses and unmatched routes.

## Review and enforcement

The review covered every API source feature, public contracts, Nest composition, repository transactions and the architecture gate. Its concrete correction centralizes the sign-in method policy while preserving HTTP responses, schema and transaction ordering.

Using the linked guides' diagnostic rubric, the current owned slice rates **8/10 for DDD** and **10/10 for clean architecture**. These are code-review judgments. DDD's six applicable diagnostic rows pass; the cross-aggregate event row has no current flow to evaluate. The two depth points come from invariant ownership and consistent language. The remaining depth point requires an implemented, behavior-rich product core. All seven clean architecture diagnostics apply to the owned business code and pass; vendor authentication mechanics remain intentionally contained in their integration.

`tools/architecture-policy.ts` registers each file's responsibility and allowed public exports. `bun run check:boundaries` rejects framework dependencies in plain models and operations, write dependencies in queries, private feature access, direct adapter access from handlers, and source/Nest cycles. New domain models must be registered as models so these checks apply.

`bun run test:cqrs` exercises real compiled Nest buses and the plain authentication model. `bun run test:api` exercises the HTTP contract against disposable PostgreSQL, including concurrent unlinking, provider revocation and recovery, and verifies native schema validation and serialization through the real application module. Keep these behavioral and dependency checks together: correct import direction alone cannot prove account access is safe under concurrency.
