# Gloups Server v2

Favorites is the first feature in this Bun and Effect v4 server. It serves the
six Favorites and food suggestion operations on a separate listener. The mobile
app still uses the current Gloups API.

## Run locally

Install dependencies from the workspace root with `bun install --frozen-lockfile`.
Use a local PostgreSQL database and apply the
[current server migrations](../gloups-server/drizzle/README.md). Set `DATABASE_URL`
to that database and `JWT_SECRET` to the same development secret used by the
current server. The current server owns migrations and issues access tokens.

```sh
bun run --filter @gloups/server-v2 start
curl http://127.0.0.1:3001/health
curl -H "Authorization: Bearer $ACCESS_TOKEN" http://127.0.0.1:3001/favorites
```

Set `HOST` or `PORT` to change the default listener at `127.0.0.1:3001`. The
`/favorites` and `/foods` routes accept current-server access tokens. Pin a meal
by posting `{"mealId":"..."}` to `/favorites` with `Content-Type: application/json`.

## Follow the Favorites example

- [`core/favorites`](core/favorites) owns domain schemas and rules. It builds snapshots,
  applies edits, and ranks suggestions using values supplied by its callers.
- [`api/Definitions`](api/Definitions) declares the HTTP contract. The handlers in
  [`api/Layers`](api/Layers) authenticate the request, call the repository, and map
  outcomes to HTTP responses.
- [`persistence/Services`](persistence/Services) declares the repository contract.
  [`persistence/Layers`](persistence/Layers) uses Effect SQL to decode PostgreSQL
  rows and holds the row lock across a favorite edit.
- [`src/app.ts`](src/app.ts) supplies the PostgreSQL, repository, authentication,
  and Bun layers. The API and persistence layers both use core types.

Both servers read the existing PostgreSQL tables. When routing Favorites to v2,
switch the Favorites routes together so edits to a favorite go through the same
server. Keep sign-in and token refresh on the current server until they migrate.

## Verify

Set `TEST_DATABASE_URL` to a disposable PostgreSQL database with the current
server migrations applied. Run the end-to-end tests from the workspace root.

```sh
bun run nx run @gloups/server-v2:test:e2e
```
