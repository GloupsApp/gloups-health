# PostgreSQL migrations

Run these commands from the repository root with the API database's
`DATABASE_URL` set. For local development, start PostgreSQL with
`docker compose -f packages/gloups-server/docker-compose.yml up -d db`.
The API uses the `public` schema. If the URL includes a `schema` parameter,
it must be `schema=public`.

When the URL omits `sslmode`, the API and migration commands use
`sslmode=prefer`. For TLS connections, Bun must trust the server's certificate.

## New database

Run `bun run --filter @gloups/api db:migrate`. The baseline creates the full
schema, including `pg_trgm` and the catalog search index. The database role must
be allowed to install `pg_trgm` if the extension is absent.

A database created from an earlier baseline must be recreated. Its migration
history does not match this baseline.

## Schema changes

Update `src/db/schema.ts` and run `bun run --filter @gloups/api db:generate`.
Review and commit the generated SQL and snapshot. Apply the migration to a
disposable database before running the API tests.

`src/db/schema.ts` declares the catalog search index but not the extension it
needs. The baseline creates `pg_trgm` in a hand-added first statement, so keep
that line if the baseline is ever regenerated.
