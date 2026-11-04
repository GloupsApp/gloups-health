# PostgreSQL migrations

Run these commands from the repository root with the API database's
`DATABASE_URL` set. For local development, start PostgreSQL with
`docker compose -f packages/gloups-server/docker-compose.yml up -d db`.
The API uses the `public` schema. If the URL includes a `schema` parameter,
it must be `schema=public`.

When the URL omits `sslmode`, the API and migration commands use
`sslmode=prefer`. For TLS connections, Bun must trust the server's certificate.

## New database

Run `bun run --filter @mioum/api db:migrate`. The baseline creates the schema
that the historical Prisma migrations produced, including `pg_trgm` and the
catalog search index. The database role must be allowed to install `pg_trgm` if
the extension is absent.

## Database previously managed by Prisma

1. Back up the database. If it is behind, apply all checked-in Prisma migrations
   using the last release that included Prisma. The history ends at
   `20261010120000_account_recovery_and_weight_tombstones`.
2. From the release that introduces the Drizzle baseline, run
   `bun run --filter @mioum/api db:migrate:adopt`. It verifies the original
   migration names and checksums, then records the baseline in Drizzle's
   migration history. The existing tables and rows stay in place.
3. Use `bun run --filter @mioum/api db:migrate` for subsequent releases.

## Schema changes

Update `src/db/schema.ts` and run `bun run --filter @mioum/api db:generate`.
Review and commit the generated SQL and snapshot. Apply the migration to a
disposable database before running the API tests. Preserve the baseline and the
original SQL under `prisma/migrations/` so older databases can be adopted.
