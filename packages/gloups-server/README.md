# Gloups API

## Run the API locally

From the repository root, install dependencies and build the shared contracts.

```sh
bun install --frozen-lockfile
bun run contracts:build
```

Start the local PostgreSQL container and copy the development settings.

```sh
make -C packages/gloups-docker dev-up
cp packages/gloups-server/.env.example packages/gloups-server/.env
bun run --filter @gloups/server db:migrate
bun run --filter @gloups/server start:dev
```

Request `http://localhost:3000/health` to check that the server responds.

## Model provider

The API calls [Anthropic's API](https://platform.claude.com/docs) for every model
feature, through `@effect/ai-anthropic`: Claude Haiku 5.5 for words, and Claude
Sonnet 5.5 for any request that carries a photo. On the photo eval Haiku counted
about 1.6 times the weight on the plate at every effort level, with or without a
depth measurement; Sonnet was closer and twice as fast. If the provider or the
model changes, update the [privacy policy](../gloups-front/src/data/privacy.ts)
and the app's consent screen in the same pull request.

Set `ANTHROPIC_API_KEY` to enable the model. Without it, model features are
unavailable. `ANTHROPIC_MODEL` and `ANTHROPIC_PHOTO_MODEL` name other models, and
`ANTHROPIC_API_URL` another endpoint.

The account is billed per token, from its credit balance:

- When the balance is spent or a rate limit is reached, requests stop and the API
  answers `ai_rate_limited`.
- Each call's tokens and list price are written to `ai_spend`, so the cost of a
  photo or a coach request can be read from the database.

Calls send a `gloups-api/1.0` user agent and ask for inference in the United States
(`inference_geo`), which the privacy policy states and which costs 1.1 times the
list price. The model thinks before it answers, at the effort each feature asks
for, with a ceiling of 16,000 output
tokens that covers the thinking. Answers are not constrained by a schema at the
provider: the prompt asks for the shape, the answer is validated after it arrives,
and one that is not usable JSON is retried once. The French system prompt
and the tools carry a cache marker, so a second call within five minutes reads
them back at a fraction of the price; the language instruction sits after the
marker so one cached prefix serves both languages. On the last turn of a question
the API asks for the answer in words instead of withdrawing the tools, because a
history that holds tool calls needs them defined.

After the backend migration, try TypeSafe's Jev through `@effect/ai-typesafe` as an
optional first step for photos: `Decision.probability` for "is this food?" and
`Decision.locate` to box the plate while the model writes the estimate. Jev returns
typed decisions rather than meal estimates, so it adds to the model and does not
replace it. TypeSafe labels images and Box as not production-ready, so check their
status first.

## Answer in the person's language

The app sends its language, `en` or `fr`, in `Accept-Language` on every request.
The `Ingress` middleware reads it with
[`parseAcceptLanguage`](src/shared/domain/language.ts) and provides it as
`RequestLanguage`: the most wanted language the API speaks wins, the region is
ignored, and anything else, or no header, means English. Routes pass it down
explicitly, like `CurrentUser`, to the application services and into every
`AgentRequest` and `AgentConversation`.

The prompts stay in French. For French, the model gets them byte for byte. For
English, the agent appends the block in
[`language-instruction.ts`](src/ai/language-instruction.ts) at the very end of
the system prompt, after the cached prefix. Text the API writes itself for the
person, such as a batch box's note and the coach's fallback reply, has an English
version; text only the model reads stays French.

Nothing shared between people mixes languages. The catalog's filled-in macros
are always asked in French, whoever scanned the product. The estimation cache
keys an English answer apart from a French one, and French keeps the keys it
had.

What is shared keeps both languages instead. A scanned product is stored with
its French and English names from Open Food Facts, and each request reads the
name in its own language, the French one when there is no English one. The
Ciqual table in [`data/ciqual.json`](data/ciqual.json) carries both of its
names, so the model looks foods up in the person's language.

## Add a route

Each context declares its endpoints in `http/*.api.ts` and implements them in
`http/*.routes.ts`. [`src/http/api.ts`](src/http/api.ts) lists the groups, and
[`src/http/routes.ts`](src/http/routes.ts) provides their handlers.

Mark every endpoint `Authenticated` or `Public`. Use `Schema.optionalKey` for an
optional field: `Schema.optional` also accepts `null`, because the JSON codec
reads `null` as absent. [`src/http/middleware.ts`](src/http/middleware.ts) keeps
the order the app relies on: the body is read first, then the token, the rate
limit and the payload's shape.

Give every endpoint a `success` schema, so a handler returns a plain value. A
field no schema lists is dropped in production, so tests refuse it. Answers are
not checked against a contract's limits: a stored value outside them still
reaches the app.

Give every failure a home. A domain error stays in `domain/`, and a route turns it
into an error from [`src/http/errors.ts`](src/http/errors.ts), declared on the
endpoint as `error`. An undeclared failure does not compile. Nothing outside `http/`
imports HTTP, and routes reach adapters through an application port;
[`src/architecture.spec.ts`](src/architecture.spec.ts) holds both rules.

Route groups and adapters read what they need from the Effect context, so a new
service is wired once, in `servicesLayer` in [`src/app.ts`](src/app.ts). The compiler
reports anything left unprovided.

## Sign people in

Sign-in is [Better Auth](https://www.better-auth.com), behind the `Identity` port
in [`src/account/application/identity.ts`](src/account/application/identity.ts).
It answers these endpoints under `/api/auth`, outside `HttpApi` and `openapi.json`:

| Endpoint                        | Body                                                           |
| ------------------------------- | -------------------------------------------------------------- |
| `POST /api/auth/sign-up/email`  | `{ email, password, name: "" }`                                |
| `POST /api/auth/sign-in/email`  | `{ email, password }`                                          |
| `POST /api/auth/sign-in/social` | `{ provider: "apple" \| "google", idToken: { token, nonce } }` |
| `POST /api/auth/sign-out`       | `{}`, with the token                                           |

A successful sign-in answers the signed session token in the `set-auth-token`
header and the account in `user`. The app sends that token as
`Authorization: Bearer`, and a bare token without its signature is refused. No
cookie goes to or from the app. The web sign-in at `GLOUPS_WEB_URL` is the
exception: its requests, and the redirects a browser follows while signing in,
keep the session in a cookie, as [Connect agents](#connect-agents) describes. A
session lasts `SESSION_TTL_DAYS` and moves forward once a day while it is used.
Deleting the account deletes its sessions.

Apple and Google sign-in take the identity token the phone's native sheet
returns, so the API holds no client secret or private key. `GOOGLE_CLIENT_IDS`
lists every Google client the app signs in with, and `APPLE_AUDIENCES` starts
with the app's bundle ID. Leave either empty to turn that provider off.

Better Auth writes to `users`, `session`, `account` and `verification` through
[`better-auth-database.ts`](src/account/infrastructure/better-auth-database.ts),
which runs its queries on the API's own Effect database and transactions. Its
hooks apply [`domain/identity.ts`](src/account/domain/identity.ts): an account
keeps its address, and no name, picture, IP address, device, or provider token.

The API's own limiter counts these endpoints: five password attempts a minute and
thirty an hour from one IP address. Better Auth's limiter and telemetry are off.

In production, limits of ten or fewer a minute are counted strictly, by one EU
Durable Object for each caller
([`call-counter.ts`](src/infra/call-counter.ts)), which is named after a digest.
It stores the count and when its minute ends, because Cloudflare drops an object
from memory after 10 seconds without a call, and erases both when the minute is
over. The others use Cloudflare's rate limit counters, which are
only about right: 14 wrong passwords in 22 seconds once passed a limit of five.
If a counter does not answer, the call goes through. Limits by the hour are
counted in the memory of each isolate, so they are only about right too.

Password reset and email verification need a mail provider, which Gloups does
not have yet. Until then, a password account's address stays unverified, and
Better Auth refuses an Apple or Google sign-in with the same address rather than
joining the two: someone could have signed up with an address that isn't theirs.

## Connect agents

People connect an AI agent to their account through the MCP endpoint at `/mcp`,
behind OAuth 2.1. The OAuth server is Better Auth's
[OAuth provider plugin](https://www.better-auth.com/docs/plugins/oauth-provider),
set up in
[`better-auth-identity.ts`](src/account/infrastructure/better-auth-identity.ts).
Set `GLOUPS_WEB_URL` to where [gloups-web](../gloups-web/README.md) runs, such
as `https://my.gloups.app`. Unset, agent access and `/mcp` are off.

An agent finds its way in from the endpoint itself:

1. `/mcp` answers a request without a token with `401` and a
   `WWW-Authenticate` header that points to
   `/.well-known/oauth-protected-resource/mcp`.
2. That document names the authorization server, whose metadata is at
   `/.well-known/oauth-authorization-server/api/auth`.
3. The agent registers itself at `/api/auth/oauth2/register` with no account,
   then sends the person to `/api/auth/oauth2/authorize` with PKCE and the
   `resource` of `/mcp`.
4. The API sends them to the web's `/sign-in`, then `/consent`, where they choose
   which scopes to allow. The web posts the answer to `/api/auth/oauth2/consent`
   and the browser returns to the agent with a code.
5. The agent swaps the code at `/api/auth/oauth2/token` for an access token,
   valid an hour, and a refresh token, valid `SESSION_TTL_DAYS`.

The scopes are in
[`@gloups/contracts`](../gloups-contracts/src/agent-access.ts):
`meals:read`, `meals:write`, `body:read`, `body:write`, `plan:read` and
`plan:write`, plus `offline_access` for the refresh token. None opens the
account, and there is no OpenID scope, so an agent never sees an email address.

Tokens are opaque and stored as SHA-256 digests. `/mcp` looks each one up in
the database on every request, through
[`agent-grants.ts`](src/account/infrastructure/agent-grants.ts), and accepts it
only for the `/mcp` resource. Disconnecting an agent with
`DELETE /me/agents/:clientId` removes its consent and every token it holds, so
its access ends at once. Better Auth's own `/oauth2/delete-consent` and
`/oauth2/update-consent` leave the tokens working, so the API answers them, and
the plugin's `/admin/` endpoints, with `404`. `GET /me/agents` lists the
connected agents. These two routes take the app's bearer token, or the web's
session cookie when the request comes from `GLOUPS_WEB_URL`, which they answer
with CORS for that origin alone. A cookie sent from any other origin, or with
none, is refused.

An agent opens an MCP session, then sends each call apart. Cloudflare may hand
every one to another isolate, while the MCP server keeps sessions in memory, so
[`mcp.routes.ts`](src/mcp/mcp.routes.ts) opens a session again for each call. Keep
nothing about an agent between two calls.

The tools are in [`src/mcp/tools.ts`](src/mcp/tools.ts). Each one checks its
scope and runs as the person who granted the token. A refused scope comes back
as a tool error, not a protocol error. Tool arguments never reach logs, metrics
or span attributes; the request metric counts `POST /mcp` as one route. The
limiter allows each person 60 MCP requests a minute and 1,000 an hour, and each
address 5 registrations a minute and 20 an hour.

The web sign-in shares its cookie with the API. With the web at `my.gloups.app`
and the API at `api.gloups.app`, the cookie is set for `gloups.app`. CORS allows
`GLOUPS_WEB_URL` alone, with credentials, on `/api/auth`.

Google and Apple sign-in on the web go through the browser, so they need more
than the phone does. Google needs `GOOGLE_CLIENT_SECRET`, the secret of the web
client listed first in `GOOGLE_CLIENT_IDS`, with
`https://api.gloups.app/api/auth/callback/google` as a redirect URI. Apple needs
a Services ID in `APPLE_WEB_SERVICE_ID` with
`https://api.gloups.app/api/auth/callback/apple` as its return URL, and a Sign
in with Apple key in `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY`.
Apple takes a client secret for six months at most, so the API signs one from
the key at start and again every 30 days. Leave these empty to keep Google and
Apple to the phone.

To try it locally, run the API with `GLOUPS_WEB_URL=http://localhost:3001`, run
`gloups-web`, then add the server to an MCP client, for example:

```sh
claude mcp add --transport http gloups http://localhost:3000/mcp
```

## API documentation

[`openapi.json`](openapi.json) is generated from the endpoints. After changing
one, run `bun run openapi`; a test fails until the file matches.

## Observe the API

In production, [`src/worker.ts`](src/worker.ts) exports allowlisted traces,
logs, and metrics to Axiom (`stage === 'prod'`) and writes anonymous mobile
events to Cloudflare Workers Analytics Engine. When running locally from
[`src/main.ts`](src/main.ts), nothing is exported unless
`OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` is set; `OTEL_TRACES_SAMPLER_ARG` sets the
sampling ratio from 0 to 1. `GET /healthz` checks the database and stays
untraced.

Health data must never reach telemetry, so
[`private-tracer.ts`](src/observability/private-tracer.ts) keeps a short list of
span attributes and drops everything else. Effect records URLs with their query,
SQL text, and model prompts, so add to that list only what can never hold a
person's data. Failures leave as their kind, without a message. Metric labels and
log fields take fixed names: the route template, never the path.

`POST /api/telemetry/mobile` takes anonymous events from the app, in a contract of
closed lists with no ids. They are counted as metrics and written to Workers
Analytics Engine in production. A storage failure is counted and never reaches
the app.

[`telemetry.e2e.test.ts`](test/telemetry.e2e.test.ts) sends marked data through
the API and checks that none of it reaches traces, logs, metrics, or Analytics
Engine.

## Find Effect source and examples

Use the API's existing code for Gloups conventions. Start with
[`src/app.ts`](src/app.ts) for HTTP wiring or
[`src/db/database.ts`](src/db/database.ts) for PostgreSQL.
[`src/architecture.spec.ts`](src/architecture.spec.ts) lists the contexts that
follow the layered structure. Model new code on those, not on folders that have
not moved yet.

After `bun install --frozen-lockfile`, the published TypeScript source is under
`node_modules/effect/src`,
`node_modules/@effect/platform-bun/src`,
`node_modules/@effect/sql-pg/src`, and
`node_modules/@effect/ai-anthropic/src`.
Point `rg --no-ignore` at the relevant source directory.

For upstream tests and examples, reuse the checkout for the API's pinned
version. If the checkout is missing, run these commands from the repository root.

```sh
effect_version=$(node -p 'require("./packages/gloups-server/package.json").dependencies.effect')
git clone --depth 1 --branch "effect@$effect_version" \
  https://github.com/Effect-TS/effect.git ".local/effect-$effect_version"
```

Start with the relevant section of `LLMS.md` in the checkout. Look in
`packages/effect/test/` for core Effect, Schema, and HTTP examples, in
`packages/platform/bun/test/` for Bun, in `packages/sql/pg/test/` for PostgreSQL,
and in `packages/ai/openai-compat/test/` for AI.
Treat the checkout as read-only reference material. Keep imports pointed at the
installed packages.

## Typecheck the API

`bun install --frozen-lockfile` patches the API's TypeScript compiler with
`@effect/tsgo`. `bun run typecheck` uses that compiler for the API.

## Lint the API

`bun run check` includes the API's type-aware Effect rules. To run only the API lint,
use `bun run nx run @gloups/server:lint`. The command uses the Oxlint binaries supplied
by `@effect/tsgo`.

The API pins Effect's HTTP and PostgreSQL packages. Its lint config allows their
unstable APIs while enforcing the other recommended Effect rules.
[Effect tsgo and Oxlint setup](https://github.com/Effect-TS/tsgo/blob/main/docs/README.md)

## Deploy with Alchemy

[`src/worker.ts`](src/worker.ts) packages the API as an Effect-native Cloudflare
Worker (`GloupsApi`), sharing the same routes and domain services as
[`src/app.ts`](src/app.ts). [`src/infra/resources.ts`](src/infra/resources.ts)
declares its production resources:

- **Database**: Neon PostgreSQL 18 in `aws-eu-central-1` (Frankfurt) fronted by
  Cloudflare Hyperdrive (`caching: { disabled: true }`), with committed SQL
  migrations in [`drizzle/`](drizzle/README.md) applied automatically on deploy.
  Pull request stages provision an isolated Neon project that destroys on close.
- **Storage**: EU-jurisdiction R2 buckets for meal photos (`GloupsPhotos`) and
  catalog assets (`GloupsCatalog`), plus Cloudflare Images for on-demand
  thumbnail resizing.
- **Observability**: Axiom OTel datasets (`traces`, `logs`, `metrics`, 7-day
  retention) with a least-privilege ingest token, wrapped by
  [`private-tracer.ts`](src/observability/private-tracer.ts) so personal health
  data never leaves the Worker, plus Cloudflare Workers Analytics Engine
  (`GloupsMobileEvents`) for anonymous mobile events.

Deploy from the repository root with `bun run deploy -- --stage prod` (or
`bun run dev` for local `workerd` emulation).

## Run the API tests

Run unit tests from the repository root.

```sh
bun run nx run @gloups/server:test
```

For end-to-end tests, set `TEST_DATABASE_URL` to a disposable PostgreSQL database.
The suite creates and deletes synthetic records. Apply the schema and run the suite.
[`scripts/test-e2e.ts`](scripts/test-e2e.ts) runs the test files in one worker
per core, each on its own copy of that database (`<name>_1`, `<name>_2`, …),
which it makes with `CREATE DATABASE … TEMPLATE` and drops afterwards. The role
needs `CREATEDB`, and nothing else may be connected to the database while the
copies are made.

```sh
DATABASE_URL="$TEST_DATABASE_URL" bun run --filter @gloups/server db:migrate
bun run nx run @gloups/server:test:e2e
```
