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

For a database already managed by Prisma, follow the [migration guide](drizzle/README.md).

## Use the Effect language service

`bun install --frozen-lockfile` patches the API's TypeScript compiler with
`@effect/tsgo`. `bun run typecheck` uses that compiler for the API.

To use Effect diagnostics and quick fixes in VS Code or Cursor, install the
TypeScript 7 extension and open `packages/gloups-server` as a workspace folder.
Select the workspace TypeScript version when the editor prompts you.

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
