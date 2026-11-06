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
bun run --filter @gloups/api db:migrate
bun run --filter @gloups/api start:dev
```

Request `http://localhost:3000/health` to check that the server responds.

## Model provider

The API calls DeepSeek V4.1 Flash through [OpenCode Go](https://opencode.ai/docs/go/)
for every model feature. This is the MVP choice and is expected to change. If it
does, update the privacy page in [`src/privacy.routes.ts`](src/privacy.routes.ts).

Set `OPENCODE_API_KEY` to enable the model. Without it, model features are
unavailable.

OpenCode Go has limits that the API inherits:

- Usage is capped per model in monthly dollars, with 5-hour (20%) and weekly (50%)
  allowances inside the cap. The Go plan's cap for this model is $100 a month.
- At the cap, requests stop. The API answers `ai_rate_limited` until the allowance
  resets. Enabling Extra Usage in OpenCode falls back to the account's balance.
- Go is designed for coding agents, and OpenCode monitors traffic for abuse.
- Go and Go Plus are for a single-member workspace.

Calls send a `gloups-api/1.0` user agent and a session ID per conversation, because
Go refuses a call without `x-opencode-session`. They do not send `response_format`,
because one of Go's upstreams refuses it at random, so answers are validated after
they arrive. An answer that is not usable JSON is retried once.

After the backend migration, try TypeSafe's Jev through `@effect/ai-typesafe` as an
optional first step for photos: `Decision.probability` for "is this food?" and
`Decision.locate` to box the plate while DeepSeek writes the estimate. Jev returns
typed decisions rather than meal estimates, so it adds to DeepSeek and does not
replace it. TypeSafe labels images and Box as not production-ready, so check their
status first.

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

## API documentation

[`openapi.json`](openapi.json) is generated from the endpoints. After changing
one, run `bun run openapi`; a test fails until the file matches.

## Observe the API

The API sends nothing unless `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` is set. With an
endpoint, it exports traces over OTLP and writes operational JSON lines to
stdout. `METRICS_PORT` serves Prometheus metrics on a separate listener, bound to
`METRICS_HOST`, which defaults to loopback. `OTEL_TRACES_SAMPLER_ARG` is the share
of requests to trace, from 0 to 1. `GET /healthz` reports whether the API can
reach its database, and sits outside the public API.

Health data must never reach telemetry, so
[`private-tracer.ts`](src/observability/private-tracer.ts) keeps a short list of
span attributes and drops everything else. Effect records URLs with their query,
SQL text, and model prompts, so add to that list only what can never hold a
person's data. Failures leave as their kind, without a message. Metric labels and
log fields take fixed names: the route template, never the path.

`POST /api/telemetry/mobile` takes anonymous events from the app, in a contract of
closed lists with no ids. They count in Prometheus and, with `CLICKHOUSE_URL` set,
are stored in ClickHouse. A storage failure is counted and never reaches the app.

[`telemetry.e2e.test.ts`](test/telemetry.e2e.test.ts) sends marked data through
the API and checks that none of it reaches a collector. To run the stack locally,
see the [Docker guide](../gloups-docker/README.md).

## Find Effect source and examples

Use the API's existing code for Gloups conventions. Start with
[`src/app.ts`](src/app.ts) for HTTP wiring or
[`src/db/database.ts`](src/db/database.ts) for PostgreSQL.
[`src/architecture.spec.ts`](src/architecture.spec.ts) lists the contexts that
follow the layered structure. Model new code on those, not on folders that have
not moved yet.

After `bun install --frozen-lockfile`, the published TypeScript source is under
`packages/gloups-server/node_modules/effect/src`,
`packages/gloups-server/node_modules/@effect/platform-bun/src`,
`packages/gloups-server/node_modules/@effect/sql-pg/src`, and
`packages/gloups-server/node_modules/@effect/ai-openai-compat/src`.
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
use `bun run nx run @gloups/api:lint`. The command uses the Oxlint binaries supplied
by `@effect/tsgo`.

The API pins Effect's HTTP and PostgreSQL packages. Its lint config allows their
unstable APIs while enforcing the other recommended Effect rules.
[Effect tsgo and Oxlint setup](https://github.com/Effect-TS/tsgo/blob/main/docs/README.md)

## Run the API tests

Run unit tests from the repository root.

```sh
bun run nx run @gloups/api:test
```

For end-to-end tests, set `TEST_DATABASE_URL` to a disposable PostgreSQL database.
The suite creates and deletes synthetic records. Apply the schema and run the suite.

```sh
DATABASE_URL="$TEST_DATABASE_URL" bun run --filter @gloups/api db:migrate
bun run nx run @gloups/api:test:e2e
```
