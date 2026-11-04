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
