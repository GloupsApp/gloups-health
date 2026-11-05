# Gloups Docker

Docker files for Gloups.

`docker-compose.dev.yml` runs the local PostgreSQL that the API uses in
development. It listens on port 5433, and the API's `.env.example` already points
at it.

```sh
make -C packages/gloups-docker dev-up
make -C packages/gloups-docker dev-down
make -C packages/gloups-docker dev-reset
```

`dev-reset` deletes the local database.
