# Gloups

The account slice runs one NestJS API and an Expo iOS/Android client. It supports email/password registration, verification and recovery, Apple and Google sign-in through the native system browser, explicit method linking, a protected account round trip, persisted sessions, and sign-out.

## Workspace packages

- [`@gloups/typescript-config`](packages/typescript-config/README.md) provides strict base, Node, NestJS, Expo, and library compiler presets. Each consumer declares a `workspace:*` development dependency and extends the appropriate preset by package name. Application aliases and output paths stay local; the presets contain no cross-application aliases.
- [`@gloups/ultracite-config`](packages/ultracite-config/README.md) provides Ultracite profiles for Vite+'s Oxlint/Oxfmt tools and React Native ESLint checks. The API uses Oxlint, which is also the official Nest CLI's linting default, without a community Nest-specific plugin. The root `vite.config.ts` composes these profiles, scopes React rules to mobile and UI, and configures staged checks. `bun run check` runs Vite+ checks and the React Native framework checks.
- [`@gloups/ui`](packages/ui/README.md) provides native Expo UI buttons, the universal account heading, and colour tokens. React/React Native are peers; Expo UI and React Native Web are optional peers for their respective platforms. Vite Task builds UI before mobile, and `bun run ui:test:web` verifies its compiled export through the real web adapter.
- [`@gloups/observability`](packages/observability/README.md) provides the bounded mobile telemetry runtime, crash sanitizers, Expo plugin and private release artifact tooling. The app supplies its configuration and journey outcomes; `bun run test:mobile:unit` checks the package and app integration.

Compiler and lint configuration are ordinary workspace dependencies. Workspace `vite.config.ts` files define Vite Task commands using the shared `tools/vite-tasks.ts` helper, which orders dependency builds and compiler checks. Shared configuration follows the [Vite+ monorepo guide](https://viteplus.dev/guide/monorepo) and [Ultracite's workspace configuration guidance](https://www.ultracite.ai/docs/monorepos.md). Build and typecheck tasks cache their declared outputs and environment inputs; development servers, previews, tests, and mutating fixes run uncached. Blume builds also run uncached because its preview requires a generated dependency symlink that the task cache does not restore.

[Changesets](.changeset/README.md) records shared-package changes and updates private package versions and internal dependencies. All workspaces remain private, with no npm publishing workflow. The included Changeset covers the new configuration and UI packages.

## Vite+ tooling

The workspace pins Vite+ `1.4.0`. After `bun install --frozen-lockfile`, use the local CLI through `bunx vp` or the root scripts:

```sh
bun run check
bun run fix
bun run format:check
bun run typecheck
bunx vp run api:build
bunx vp run mobile:dev
bunx vp run test:mobile:unit
```

`check` rejects inline lint suppressions in authored source, then runs Vite+ formatting/linting and React Native ESLint checks. Compiler validation stays in `typecheck`; Vite+'s `typeAware` and `typeCheck` options are disabled so each workspace's existing TypeScript projects remain the source of compiler checks. Husky runs `bun run staged` for the suppression gate and Vite+ fixes on staged files, followed by React Native framework lint.

`tsconfig.vite.json` checks the root and workspace Vite+ configurations and the shared task helper with the strict Node preset and skips vendor declaration checking. Vite's optional Volar types pull in an older `vscode-jsonrpc` declaration whose map iterators conflict with TypeScript 6's standard library. Authored configuration remains checked; other root configuration retains its existing compiler project.

Use [`vp run`](https://viteplus.dev/guide/run) with the repository's named scripts for Nest, Expo/Metro, Blume, and tests. Workspace scripts delegate to distinct task names such as `compile` and `check-types`, preserving the existing compiler and Node, Bun, and Army test runners. Root commands select workspace tasks through Vite Task; recursive commands exclude the root package to avoid invoking themselves. The task cache lives under ignored `node_modules/.vite/task-cache`. Keep the root Vite/Vitest overrides aligned with Vite+ `1.4.0` and its bundled Vitest `5.0.5` when upgrading. A global CLI is optional; see the [Vite+ installation guide](https://viteplus.dev/guide.md).

The API builds with the pinned official [Nest CLI](https://docs.nestjs.com/cli/overview),
configured in `apps/api/nest-cli.json`. Vite Task still builds workspace dependencies
first and caches the complete output. The CLI's TypeScript builder is followed by
`tsc-alias` to emit Node-compatible ESM paths with extensions while preserving the
repository's authored extensionless imports. Development continues to watch the
compiled output. Run the local CLI through the root wrapper, for example:

```sh
bun run api:nest --version
bun run api:nest generate service modules/iam/accounts/example --no-spec --dry-run
```

Generation uses official schematics, and `--dry-run` leaves source files untouched.
Generated code still needs the repository's public contracts, architecture-policy
registration and test-runner conventions. Nest's [default linting workflow](https://docs.nestjs.com/first-steps#linting-and-formatting)
uses Oxlint; the monorepo runs it through Vite+ and keeps its shared Oxfmt formatter.
There is no Nest-specific community lint plugin in the API checks.

## Gloups landing page

[`apps/docs`](apps/docs/AGENTS.md) serves the Gloups landing page with Blume's native custom-page support. `pages/index.astro` owns the standalone `/` page, with client interactions in `scripts/landing.ts`, styles in `styles/landing.css`, and static media in `public/media/`. The Markdown collection is intentionally empty. Blume builds the site into `apps/docs/dist/`.

Run these commands from the repository root:

```sh
bun run docs:dev
bun run docs:build
bun run docs:preview
bun run --filter @gloups/docs typecheck
bun run --cwd apps/docs blume check --strict
```

Add `--isolated` to `blume check` while the development server is running.

After the `verify` job passes on `main`, the `Deploy landing page` job builds and
publishes the landing page to the `gloups-landing` Cloudflare Pages project.
The `landing-production` GitHub environment holds the `CLOUDFLARE_ACCOUNT_ID`
variable and the `CLOUDFLARE_PAGES_API_TOKEN` secret. The token requires Cloudflare
Pages Write access for the Gloups account.

## Dependency maintenance

[Dependabot](.github/dependabot.yml) checks the root Bun workspace and API Docker/Compose images each weekday, and GitHub Actions each Monday. Related minor and patch updates share pull requests; major updates remain separate for review. Version updates wait three days after release, with bounded open PR counts. Keep exact manifest versions, the committed `bun.lock`, Docker image digests, and full GitHub Action commit pins in update PRs. Existing CI installs with `--frozen-lockfile` and tests every dependency PR.

The [dependency security workflow](.github/workflows/dependency-security.yml) audits the entire Bun lockfile on every PR, push to `main`, and daily at 06:17 UTC. Run `bun audit --audit-level=high` locally to reproduce the high/critical failure gate; run `bun audit` to review all severities. Auditing requires the registry advisory service and fails if it is unavailable. The workflow also uses GitHub dependency review to reject newly introduced high/critical vulnerabilities in runtime, development, and unknown scopes.

GitHub currently supports [Bun version updates, but not Bun security update PRs](https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories#bun), and its [dependency graph does not parse `bun.lock`](https://docs.github.com/en/code-security/reference/supply-chain-security/dependency-graph-supported-package-ecosystems). The Bun audit covers transitive npm dependencies that GitHub cannot see. Keep dependency graph, Dependabot alerts, and Dependabot security updates enabled in the repository's security settings; automatic security PRs cover supported ecosystems such as GitHub Actions. Security updates run independently of the version-update schedule and cooldown.

Review Expo/React/React Native changes against the installed Expo SDK, including peer dependencies in shared packages. Run `CI=true bunx expo install --check` from `apps/mobile` during update review; native module changes also require fresh iOS/Android builds and the relevant acceptance journeys. Verify that Vite+, the aliased Vite override, and the bundled Vitest override remain compatible. When updating Node/Bun images, align the workflow inputs, manifest engines/`packageManager`, `.node-version`, and setup instructions. PostgreSQL updates must also align the image in `apps/api/check-image.sh`; Dependabot does not edit shell image references.

Root security overrides keep transitive packages patched while upstream dependencies still request vulnerable releases. Parent-scoped rules preserve the other js-yaml, path-to-regexp, and esbuild API versions used in this workspace. Glob and minimatch require their patched major versions; Zod uses the same patched version as the application. These scoped rules require Bun `1.4.4` and lockfile format 3, including inside Docker builds. Remove an override once all affected parents resolve safe versions without it, then rerun the full audit and relevant checks.

The `deepmerge` override selects [`@stackline/deepmerge`](https://github.com/alexandroit/stackline-deepmerge) `1.1.0`, a compatible replacement that fixes [prototype poisoning](https://github.com/advisories/GHSA-gcqx-w48m-w2h4); upstream `deepmerge` has no patched release. `bun run test:dependencies` exercises the replacement through its real consumers, including malicious merge inputs and the merge options they use. CI runs these regressions alongside the existing checks. Keep this replacement until upstream ships a verified fix; downgrading upstream to evade the advisory's version range leaves the poisoning behavior present.

Maintainers should monitor [Dependabot alerts](https://github.com/GloupsApp/gloups-health/security/dependabot), failed scheduled audits, and upstream advisories. Triage critical findings immediately and prioritize high findings before routine updates. Record impact and remediation in the update PR, update the affected direct dependency or its parent for transitive fixes, regenerate the Bun lockfile, and run the existing checks. Use a coordinated manual upgrade when a safe fix requires breaking changes. If a vulnerable release is already deployed, assess exposure, mitigate it, deploy the tested fix, and record the incident and follow-up work. Merge dependency PRs after review and passing checks; configure repository rules to require `Bun audit`, `Dependency review`, and the existing CI checks to enforce this policy.

## Run locally

Use Node `26.12.1`, Bun `1.4.4`, and Docker. From the repository root, for a fresh checkout (skip `local:setup` when `.env.local` already exists):

```sh
bun install --frozen-lockfile
bun run local:setup
docker compose -p gloups-glo5 --env-file apps/api/.env.local -f apps/api/compose.local.yaml up -d --wait
bun run api:build
bun run api:db:migrate
```

Run `bun run api:start` and `bun run api:mail-sink` in separate terminals. Run `bun run mobile:dev` for Metro, then open a native development build. Configuration examples are in `apps/api/.env.example` and `apps/mobile/.env.example`. Setup creates secrets in ignored files and refuses to overwrite existing configuration.

For component design, run `bun run storybook:ios`, `bun run storybook:android`,
or `bun run storybook:web`. The [component catalog](apps/mobile/README.md) runs
independently of the API on port 8086. Welcome introduces the library,
Foundations documents the original Gloups colors, Components groups buttons by
function, and Recipes demonstrates interactions. It uses SDK 58 native Expo UI
controls and a separate development entry point. Normal app builds use Expo
Router and exclude Storybook.

The API uses port 4345, PostgreSQL 25445, and the synthetic inbox 4346. A physical phone needs a reachable API URL. An Android emulator can use `adb reverse tcp:4345 tcp:4345` with the default URL, or `http://10.0.2.2:4345`.

The local inbox accepts only `@example.test` addresses. Its authenticated `GET /messages` returns verification/reset URLs; use the `EMAIL_DELIVERY_TOKEN` from the ignored API environment as a bearer credential. It keeps messages in memory and never sends mail to people. Open a verification URL to verify the email, then sign in. Reset links return to `gloups-health://reset-password`.

`bun run test:admission` uses official Nest testing and discovery APIs to compile
the real application module graph and check every registered HTTP controller
handler for an admission guard or explicit `@Public()` policy. It substitutes
external runtimes and opens no listeners. Better Auth's middleware-owned protocol
remains covered by `test:api`.

Production requires HTTPS for the API and email delivery endpoint, a strong `AUTH_SECRET`, and a configured `EMAIL_DELIVERY_TOKEN`. `EMAIL_DELIVERY_URL` is an authenticated server-side delivery boundary: it receives `{ recipient, kind, url }` and must return `{ accepted: true }` only after accepting delivery. Configure a transactional delivery service there. Better Auth deliberately returns a generic password-reset response even when delivery fails; the adapter emits `AUTH_EMAIL_DELIVERY_FAILED` without identifiers or secret URLs. Verification and reset sends are throttled and can be retried.

## Apple, Google and linked methods (GLO-6)

Provider setup is optional for local email/password development. `GET /api/auth/providers` advertises only fully configured providers; Expo shows the corresponding buttons. Configure `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for a Google **Web application** OAuth client, with `${API_URL}/api/auth/callback/google` registered as a redirect URI. Configure `APPLE_CLIENT_ID` with an Apple **Services ID**, and `APPLE_CLIENT_SECRET` with its signed client-secret JWT. Associate the Services ID with the primary App ID, enable Sign in with Apple, and register the public HTTPS domain and `${API_URL}/api/auth/callback/apple` return URL. Renew the Apple client secret before its expiry (at most six months). Supplying only one half of a provider pair fails startup. Credentials stay on the API.

The supported iOS and Android flow follows [Better Auth's Expo integration](https://better-auth.com/docs/integrations/expo): `signIn.social` or authenticated `linkSocial`, the Expo authorization proxy, the native system browser, and the app's `gloups-health://` callback. The client explicitly handles the browser result so cancellation and provider errors offer a retry or another linked method. Each attempt uses an unpredictable callback path. The existing Expo cookie adapter persists the returned API session in SecureStore, and the client verifies it with the API before showing the account. Retired browser or HTTP responses cannot restore credentials after sign-out. Rebuild native apps after adding the compatible `expo-crypto` module. The Android prebuild plugin explicitly uses the application's `BuildConfig.DEBUG` for Expo's React host, so a debug build connects to Metro rather than trying to load a release bundle. Expo Go is not the acceptance target. This implementation supports the browser flow; direct ID-token submissions are deliberately closed.

Matching emails never link or merge identities. A person signs in with an existing method first, then deliberately links Apple or Google from their account within five minutes of authentication. Different provider emails, including Apple relay addresses, are allowed only in that explicit flow. The initiating session must still exist when the callback completes. Provider subjects have a database uniqueness constraint across Gloups users. A returning Apple subject can recover its already-linked email when Apple omits it; an unknown subject without an email cannot create or claim an account.

The account screen lists methods and whether provider access has been lost. Removing a method requires confirmation and another available method. Database row locks serialize simultaneous removals, and successful removal invalidates every session and pending reset token. `POST /api/auth/methods/password` requires a recent verified session and can only add the first password; reset applies only to an existing password credential. Adding a password also discards earlier reset tokens. A social-only account receives the same generic recovery response as an unknown email, without receiving a reset link or acquiring a password. Loss of every method requires recovery through the original provider. Gloups does not restore access by matching an email, transferring a provider from another account, or bypassing authentication through support.

Verification and recovery links expire after one hour. Verification delivery registers a token digest; redemption atomically marks it used and retains that marker until expiry. Reset tokens are consumed in the same vendor transaction as the password change and session revocation. Verification/reset sends and failed redemptions are throttled. Verification links issued before this token-registration support must be requested again.

Configure provider notifications before enabling these methods in production. Apple posts `{ payload: JWT }` to `${API_URL}/api/auth/provider-notifications/apple`; register that HTTPS endpoint on the primary App ID. Google Cross-Account Protection posts a signed Security Event Token with `Content-Type: application/secevent+jwt` to `${API_URL}/api/auth/provider-notifications/google`; register its RISC stream in the OAuth client's Google Cloud project. The handlers verify signature, algorithm, issuer and audience against provider JWKS. Apple consent revocation/account deletion and Google's session/token revocation or disabled-account signals invalidate affected users' sessions immediately after processing. Other users retain access. Revocation state persists across API restarts; duplicate or older signals cannot undo a newer signal, and old provider proofs are rejected. A disabled Google method requires a newer account-enabled signal before it can authenticate again. Notifications must be registered and delivered for external revocations to reach Gloups. See [Apple's notification policy](https://developer.apple.com/documentation/signinwithapple/processing-changes-for-sign-in-with-apple-accounts) and [Google RISC setup](https://developers.google.com/identity/protocols/risc).

`bun run test:api` runs both the original account journeys and signed synthetic Apple/Google provider journeys against compiled Nest, Better Auth and disposable PostgreSQL. The provider fixture lives under `apps/api/test`, uses ephemeral signing keys, and is never registered by the production entry point. It exercises account isolation, explicit links, session freshness, cancellation, expired provider proofs, callback/state reuse, first-password protection, simultaneous unlink/reset requests, provider loss and forged revocation events. The native SDK regressions cover both provider completions, cancellation, callback isolation and browser completion after sign-out.

For native provider evidence, boot the configured test device and install a fresh debug build, then run `bun run test:providers:ios` or `bun run test:providers:android`. Stop local services on 4345, 4346 and 8085 first. These commands own a disposable API/database/inbox and Metro, then clean them up. The runner configures the dedicated Android debug app's Metro address and reverse ports without clearing its credentials. The native browser shows a visibly synthetic provider page; its local HTTP proxy exists only in the test entry point. Production retains Better Auth's HTTPS proxy checks. These tests cover the real native browser/callback/SecureStore/API path with synthetic subjects; real Apple and Google consent and app configuration still need validation with registered provider clients.

The synthetic authorization form's CSP permits `gloups-health:` so its redirects can return to the native app. Production responses use Nest's default CSP.

## Production API

`https://api.gloups.app` runs the API and PostgreSQL in Docker on a dedicated
Ubuntu ARM64 VM on `srv1`. [Gloups infra](https://github.com/GloupsApp/infra)
owns its Lima boot service, private port forwarding, Cloudflare ingress, and
Prometheus target. The production VM has its own account, disk, and Docker
daemon. API images use pinned Node/Bun base images and run Node as a non-root
user, with a read-only filesystem and no Linux capabilities.

The Dockerfile separates dependency installation from compilation. It copies the
reviewed root lockfile and every workspace manifest for frozen installation,
then copies API, contracts, shared configuration, and the task helper into the
builder. Vite Task builds the API and its workspace dependencies. Production
dependencies are filtered to API/contracts. Build tools, Bun, source, and
environment files are excluded from the final runtime image.

Production sends verification and recovery emails through Resend as
`noreply@gloups.app`. Set `EMAIL_DELIVERY_PROVIDER=resend`, `EMAIL_FROM`,
`EMAIL_DELIVERY_URL=https://api.resend.com/emails`, and a sending-only,
domain-restricted key in `EMAIL_DELIVERY_TOKEN`. The default `http` provider
preserves the local inbox's `{ recipient, kind, url }` delivery protocol.

Cloudflared reaches only `127.0.0.1:4345` on the Mac. Lima forwards that port
and `127.0.0.1:9464` to the production VM; PostgreSQL stays inside the VM.
`TRUST_CLOUDFLARE_PROXY=true` accepts a valid `CF-Connecting-IP` only from a
loopback peer, so rate limits remain per client through the tunnel. Keep this
opt-in disabled for origins reached directly or through other proxies.

Bootstrap the VM with infra's `playbooks/api.yml`. Install a root-only
`/etc/gloups-api/secrets.env` **inside the VM**, using the keys in
`apps/api/.env.production.example` except `API_IMAGE`, which the release
script supplies. Generate the PostgreSQL password as random hex so it is safe
inside a database URL. Keep a private backup of these secrets.

From a clean, committed checkout with Docker and Cloudflare SSH access:

```sh
bun run api:image:check
bun run api:deploy
```

The deploy script builds an ARM64 image tagged with the exact commit, transfers
it over SSH, backs up PostgreSQL, runs migrations, and waits for live database
readiness before recording the release. If startup fails, it restores the
previous application image. Database rollback is manual; review migrations for
compatibility before deployment. It never removes database volumes. Daily
operation uses Docker restart policies and Lima's launch daemon.

Inside the VM, inspect the release with:

```sh
cd /etc/gloups-api
sudo docker compose --env-file secrets.env --env-file release.env -f compose.yaml ps
```

Use the same command prefix with `logs --tail 100 api`. To roll back the
application, substitute `previous-release.env` for `release.env` and run
`up -d --no-deps --wait api`. PostgreSQL backups under
`/var/backups/gloups-api` remain on the VM disk; copy them to a private off-host
backup before replacing the machine or its VM. The public `/healthz` checks the
database, and `/metrics` is served only on its separate private listener.

## Metrics and Grafana

The [PostHog integration](docs/posthog.md) connects anonymous mobile and API
operation outcomes with Grafana request/log/trace evidence. It also defines the
product context, environment settings and privacy limits for product agents.

The [observability guide](docs/observability.md) describes the full-stack signal
paths, privacy boundaries, service objectives, agent investigations, and rollout
verification. Its [baseline](docs/research/2026-11-01-observability-baseline.json)
records the production state before the expanded stack.

The shared [Grafana MCP setup](docs/grafana-mcp.md) lets Codex and Claude Code
query production dashboards and metrics through the
Cloudflare SSH tunnel. Developers with server access use the tracked client
configuration; Grafana credentials stay on the server.

The API starts a separate Prometheus listener at `http://127.0.0.1:9464/metrics`.
Set `METRICS_PORT` to change its port; the listener always binds to loopback and
closes with the Nest application. Startup fails if its port cannot be bound.
The public API port does not serve `/metrics`.

`gloups_api_http_requests_total` and
`gloups_api_http_request_duration_seconds` record completed responses, including
Better Auth middleware, with `method`, `route`, and `status_code` labels. Routes
use a finite allowlist, password-reset tokens become `:token`, and unknown URLs
share `unmatched`. Query strings, account identifiers, cookies, and request bodies
never become metric labels. Node process, memory, garbage collection, and event
loop metrics use the `gloups_api_` prefix. Each application owns its registry.
`gloups_api_database_ready` runs the same live database query as `/healthz` on
each scrape and reports `0` during a database outage while metrics remain available.

The [infra repository](https://github.com/GloupsApp/infra) provisions Prometheus,
Grafana, the host exporter, the Gloups overview dashboard, and alert rules with
Ansible. Once this API runs on a monitored host, add its listener to that host's
`monitoring_api_targets` and apply `playbooks/monitoring.yml` in infra:

```yaml
monitoring_api_targets:
  - targets: ["127.0.0.1:9464"]
    labels:
      environment: production
```

For a local smoke check, start the API and run
`curl --fail http://127.0.0.1:9464/metrics`. `bun run test:api` checks the private
listener, authentication/error instrumentation, secret redaction, and bounded
URL labels against the compiled API and a disposable database.

## Boundaries and contracts

The [API architecture guide](docs/api-architecture.md) maps the current domain, explains its DDD and onion boundaries, and records the review. The [identity and access glossary](GLOSSARY.md) distinguishes authentication identities, Gloups accounts, and sign-in methods.

`apps/api/src/modules/iam` groups the `authentication` and `accounts` modules behind `IamModule`. `authentication` owns Better Auth integrations and session/HTTP ports. `accounts` owns the Gloups model, separate read/write ports, `commands` and `queries`, controller, and Drizzle repository. Small features stay flat and use familiar Nest component names. Each module constructs its plain services with factory providers.

Authentication's plain `SignInMethods` model owns method availability and the rule that unlinking must retain another available method. Its provider access policy is shared with provider sign-in validation. The Drizzle adapter maps persisted facts into the model and evaluates unlinking inside the existing identity lock and transaction; it retains session checks and atomic method/session/reset-token cleanup. Domain tests cover unsupported providers, empty credentials, revocation precision, disabled access and last-method protection.

Nest CQRS dispatches Gloups-owned operations. The root registers `CqrsModule.forRoot()` once. `AccountAdmissionGuard` validates query input before dispatching `ResolveAccountCommand`, which verifies the session and provisions the Gloups binding through a thin command handler and plain `ResolveAccountService`. The guard attaches the admitted identity to that request using a private symbol. The controller fails closed without it, then dispatches `GetCurrentAccountQuery` through a thin query handler and plain `GetCurrentAccountService`, which receives only `AccountReader`. The same database supports both ports; queries never provision missing accounts. Messages and business services have no Nest dependency, so buses use explicit result types instead of Nest base classes. Better Auth continues to own its authentication HTTP protocol. This slice needs no domain events or sagas.

Public entry points define cross-feature access. Authentication exports only its session contract; its SDK engine and HTTP middleware stay private. Accounts exports no Nest providers. The capability graph uses static Nest module imports. Dynamic registration is reserved for actual options: `CqrsModule.forRoot()` and the official `@nestjs/drizzle` adapter's `DrizzleModule.forRootAsync()`. `ApiConfigModule` validates configuration once per application, and the Drizzle factory injects that contract to create and own its node-postgres pool through `drizzle-orm/node-postgres`. The adapter closes the pool on shutdown; the standalone migrator uses the same driver and closes its own pool. Repositories and `BetterAuthService` receive the connection through `@InjectDrizzle`. Although the framework token is global, the architecture gate restricts access to repositories, integrations, and wiring. Readiness checks run before HTTP listening and on every explicitly public `/healthz` request. A database unique constraint and conflict-safe transaction still bind each auth identity to one immutable Gloups UUID, including concurrent first requests.

Authored application imports use extensionless feature aliases, for example `import { ResolveAccountService } from "@accounts/commands/resolve-account.service"`. Root aliases also let Army specs import fixtures and contracts without parent-directory chains. Application compiler configs declare paths relative to their own roots for output rewriting. `tsc-alias` converts compiled JavaScript and declaration imports to relative ESM paths with extensions, so production still runs on Node without an alias loader. Generated vendor imports retain their original conventions.

`apps/api/AGENTS.md` records the convention. `tools/architecture-policy.ts` explicitly registers each source file’s feature, responsibility, public symbols, permitted Nest exports, and approved framework modules. `check:boundaries` validates these contracts, framework-independent models/messages/ports/operations, query access to read ports, ORM/SDK confinement, and acyclic source and Nest module dependencies. It resolves public re-exports and dynamic module factories without executing the application. Regression fixtures cover forbidden dependencies, query imports of writes, direct repository access from handlers, source/module cycles, broad exports, and unreviewable metadata. Folder names grant no permissions.

`GET /api/me` accepts no owner selector. The server verifies the session and email before resolving the account. Unknown query parameters fail with `INVALID_REQUEST`. `AppModule` registers Nest's built-in `StandardSchemaValidationPipe` and `StandardSchemaSerializerInterceptor` globally, and the account route attaches the existing Zod contracts through `@Query({ schema })` and `@SerializeOptions({ schema })` metadata. The admission guard invokes the native pipe before provisioning, including an early rejection of reserved own query keys that Nest would otherwise remove. Parameter pipes run after guards, so the route decorator alone cannot preserve that ordering.

The native serializer validates the account fields against the strict shared response schema. The controller keeps a broad output-container check because Nest skips primitives, null and streamable files and serializes arrays as collections. Invalid server output stays a sanitized `503 SERVICE_UNAVAILABLE`; native input failures map to the existing `400 INVALID_REQUEST` envelope. `/healthz` uses a private response schema. Direct application errors still validate against `apiErrorSchema`, while auth endpoints, provider payloads, configuration and email delivery keep validation in their owning integration. The HTTP bridge adds a stable throttle code and standard `Retry-After` header.

`packages/contracts` owns the runtime schemas and shared password policy. `bun run contracts:generate` exports OpenAPI 3.1 and generates the TypeScript SDK with Hey API and Zod response/request validators. The owned client wrapper validates every success and error payload, including empty/204 results for which generated clients can skip validation. Expo sends cookies from Better Auth's dedicated Expo client using `credentials: "omit"`; SecureStore holds session credentials. Foreground checks revalidate with the server. A lifecycle check after body decoding rejects retired responses before the Expo SDK can persist cookies. Sign-out clears local credentials even if remote revocation cannot be confirmed and checks that clearing succeeded before reporting local sign-out.

`BetterAuthService` owns one Better Auth instance per Nest application and awaits its context in `onModuleInit`. HTTP handling, session verification and email delivery are injectable providers. The authentication module registers the existing HTTP provider's bound handler as middleware; the session contract uses `useExisting`. Army substitutes provider transport through Nest overrides and retains the shared service.

`ProviderNotificationVerifier` is a private injectable integration backed by `jose`. It receives validated configuration and per-application Apple/Google JWKS resolvers through Nest. Army overrides only those key resolvers with ephemeral fixture keys, retaining the production signature and claims validation.

`DrizzleSecurityRepository` receives the named IAM database through `@InjectDrizzle(IDENTITY_DATABASE)`. Better Auth security hooks and provider notification handlers use this private Nest provider for their database operations.

Authored code inherits the strict TypeScript baseline. The API skips vendor declaration checking because the pinned Better Auth/Drizzle declarations reference optional database drivers and contain incompatible declaration signatures. Generated Hey API runtime code has a separate compiler project with only `exactOptionalPropertyTypes` disabled; the generated runtime explicitly assigns `undefined` to optional fields. These exceptions do not apply to authored logic. Ultracite ignores generated vendor code through its existing preset.

## Verify

```sh
bun run check
bun run check:boundaries
bun run contracts:check
bun run typecheck
bun run api:build
bun run test:cqrs
bun run test:admission
bun run test:http
bun run test:mobile:unit
bun run ui:test:web
bun run mobile:build
bun run test:api
bun run api:image:check
```

CI runs these gates with the pinned Node/Bun versions. Trusted branches use two Linux ARM64 self-hosted runners labeled `gloups-health`, provisioned by [Gloups infra](https://github.com/GloupsApp/infra) inside a dedicated Ubuntu VM on `srv1`. Fork pull requests use `ubuntu-latest`; every external contributor’s workflow also requires maintainer approval. Review workflow changes before approving a fork run, since a fork can change the runner selection. The root build also includes the Gloups landing page in `apps/docs`, rendered through Blume's native custom-page support. `test:api` runs Army's engine-free API target with `fetch`, value matchers, and the application's runtime schemas. A serial group starts its own disposable PostgreSQL 18.6 container, applies reviewed Drizzle migrations, and launches the compiled API using Node. Seventeen API specs cover verification, two-account isolation, invalid requests, concurrent provisioning, persistence across API/database restarts, recovery, revocation, sign-out, expiry, delivery failure, throttling, database upgrades, malformed response/error contracts, private metrics, database readiness during outages, Resend delivery, and trusted proxy client isolation. Fixture process paths are independent of Army's working directory, and cleanup removes only its own container and volume. `test:integration` remains an alias for `test:api`.

CQRS validation includes 37 architecture fixtures, a compiled Nest application-context test, and the Army API specs. The bus test checks handler discovery, rejection of unauthenticated and unverified commands before writes, identity-scoped reads, and read-only queries even when a binding is missing. HTTP acceptance also checks that invalid input is rejected before provisioning. Alias fixtures verify that public contracts remain accessible and private feature imports remain forbidden. `test:cqrs` runs the compiled bus test in CI.

`test:mobile:unit` runs three typed SDK integration regressions with the pinned native fetch implementation and simulated native XHR/FileReader/storage I/O. They verify that delayed, canceled responses cannot restore credentials after confirmed or unconfirmed remote sign-out, and that swallowed native storage failures cannot be reported as successful local clearing. A subsequent current session must still work. The delayed-body regression fails when the post-decode lifecycle guard is removed. Native Army coverage also requests a real recovery link and checks reopening its form after cancelling; repeated links always start a fresh form.

The account endpoint declares its admission guard; `/healthz` declares its intentional anonymous policy through `@Public()`.

The additive `0001_rate_limit_audit_timestamps.sql` migration gives rate-limit counters real `created_at` and `updated_at` audit columns while preserving Better Auth's `last_request` window timestamp. PostgreSQL backfills existing rows and supplies insert defaults; Drizzle advances the update timestamp on writes. Army verifies that applying the reviewed migration to an existing counter preserves its key, count, and window time, populates audit fields, and supplies defaults for new rows. The HTTP throttle journey checks that real Better Auth writes advance `updated_at`.

The pinned combination is NestJS/common/core/platform-node `12.3.0`, Nest CQRS `12.1.2`, Nest Drizzle `0.0.2`, Better Auth/Expo/Drizzle adapter `1.7.14`, Drizzle ORM `0.45.4`, Drizzle Kit `0.31.11`, node-postgres (`pg`) `8.23.1` with `@types/pg` `8.23.1`, PostgreSQL `18.6` (image digest in Compose), Zod `4.6.7`, Hey API `0.99.0`, and Node `26.12.1`. Expo is pinned to `58.0.22` with React Native `0.88.1` and compatible native modules. Compiled aliases use `tsc-alias` `1.9.9`.

Army's `e2e` runner is pinned at `0.21.3` and its mobile engine at `0.12.4`. `bun run test:mobile:ios` and `bun run test:mobile:android` run the registration/verification/account/relaunch/sign-out journey with generated synthetic credentials. Start the local API, inbox, and Metro on port 8085 first, and install the native debug build with the matching port (`RCT_METRO_PORT=8085 expo run:ios --port 8085` or `expo run:android --port 8085`). These commands reuse the running Metro server; the pinned CLI rejects combining `--port` and `--no-bundler`. For an iOS build without Metro running, use `RCT_METRO_PORT=8085 expo run:ios --no-bundler`. These builds load Metro from their configured address and have no `expo-dev-client` dependency. Set `GLO5_IOS_DEVICE` or `GLO5_ANDROID_DEVICE` to select an available test device. The default devices are `Gloups GLO-5 iPhone` and `emulator-5560`; the tests never erase a device or reset its keychain. The iOS fixture expects the simulator's default password AutoFill prompts. For Android, reverse port 8081 to Metro 8085 as well as the API port. Army reports and traces are ignored under `e2e/mobile/.e2e`; API reports use `e2e/api/.e2e`.

The Army mobile journey passed again with the shared UI package on 30 October 2026 on an iPhone 17e simulator (iOS 27.0) and a Pixel 8 emulator (Android API 37), including password-reset form re-entry. Native debug builds were installed during GLO-5 validation. Native acceptance exercised the dedicated Better Auth Expo client, SecureStore persistence across app restarts, and the generated feature client against the running API. Email acceptance used the synthetic inbox. The journey waits for registration form transitions and handles native permission prompts, iOS password suggestions and save-password dialogs, and the system confirmation when returning from a verification link. HTTP contracts, authentication policy, and readiness responses are preserved by the module refactor; the rate-limit audit columns are an additive schema change.
