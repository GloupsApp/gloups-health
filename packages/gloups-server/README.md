# Gloups API

## Run the API locally

From the repository root, install dependencies and build the shared contracts.

```sh
bun install --frozen-lockfile
bun run contracts:build
```

Start the local PostgreSQL container and copy the development settings.

```sh
docker compose -f packages/gloups-server/docker-compose.yml up -d db
cp packages/gloups-server/.env.example packages/gloups-server/.env
bun run --filter @mioum/api db:migrate
bun run --filter @mioum/api start:dev
```

Request `http://localhost:3000/health` to check that the server responds.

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
use `bun run nx run @mioum/api:lint`. The command uses the Oxlint binaries supplied
by `@effect/tsgo`.

The API pins Effect's HTTP and PostgreSQL packages. Its lint config allows their
unstable APIs while enforcing the other recommended Effect rules.
[Effect tsgo and Oxlint setup](https://github.com/Effect-TS/tsgo/blob/main/docs/README.md)

## Run the API tests

Run unit tests from the repository root.

```sh
bun run nx run @mioum/api:test
```

For end-to-end tests, set `TEST_DATABASE_URL` to a disposable PostgreSQL database.
The suite creates and deletes synthetic records. Apply the schema and run the suite.

```sh
DATABASE_URL="$TEST_DATABASE_URL" bun run --filter @mioum/api db:migrate
bun run nx run @mioum/api:test:e2e
```
