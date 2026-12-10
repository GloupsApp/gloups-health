# Gloups Docker

Local PostgreSQL container for API development and e2e tests. Production
infrastructure lives in [`alchemy.run.ts`](../../alchemy.run.ts) and deploys to
Cloudflare Workers, Neon EU PostgreSQL, EU R2, Workers Analytics Engine, and
Axiom.

## Run PostgreSQL

The local database listens on port 5433, matching
[`packages/gloups-server/.env.example`](../gloups-server/.env.example).

```sh
make -C packages/gloups-docker dev-up
make -C packages/gloups-docker dev-down
make -C packages/gloups-docker dev-reset
```

`dev-reset` removes the local PostgreSQL volume.
