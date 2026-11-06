# Gloups Docker

Docker files for Gloups: local services, a local telemetry stack, and the API
image.

| Path                     | Purpose                                            |
| ------------------------ | -------------------------------------------------- |
| `docker-compose.dev.yml` | PostgreSQL, and telemetry under a compose profile  |
| `docker-compose.yml`     | The API as it is deployed                          |
| `gloups-api/Dockerfile`  | The API image                                      |
| `otel-collector/`        | Sends traces to Tempo and ClickHouse               |
| `alloy/`                 | Sends the API container's operational logs to Loki |
| `grafana/provisioning/`  | The ClickHouse data source                         |

## Run PostgreSQL

The local database listens on port 5433, and the API's `.env.example` already
points at it.

```sh
make -C packages/gloups-docker dev-up
make -C packages/gloups-docker dev-down
make -C packages/gloups-docker dev-reset
```

`dev-reset` deletes the local data, telemetry included.

## Run the telemetry stack

```sh
make -C packages/gloups-docker telemetry-up
```

Grafana opens on <http://127.0.0.1:3001>, with Loki, Tempo, Prometheus-compatible
metrics, and ClickHouse as data sources. ClickHouse answers on port 8123, and the
collector takes OTLP over HTTP on port 4318.

Point an API running from source at the collector in its `.env`:

```sh
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT="http://127.0.0.1:4318/v1/traces"
METRICS_HOST="0.0.0.0"
METRICS_PORT="9464"
```

Logs reach Loki only from the API container below, because Alloy reads them from
Docker. `telemetry-down` stops the stack, and `telemetry-reset` deletes its data.

## Run the API image

```sh
cp packages/gloups-docker/.env.example packages/gloups-docker/.env
make -C packages/gloups-docker prod-build
make -C packages/gloups-docker prod-up
```

The API answers on port 4345. The entrypoint applies migrations before the API
starts; set `DISABLE_DB_MIGRATIONS=true` to skip them. Set `PLATFORM` and `TAG` to
build for another target.

## Deploy the API

This repository owns the image, the Compose file, and the release. `gloups/infra`
owns the guest: it creates the VM, its Docker daemon, and the agents that collect
telemetry. Create root-only `/etc/gloups-api/secrets.env` in the guest from
[`.env.example`](.env.example), without `API_IMAGE`, then run this from a clean
checkout:

```sh
bun run api:deploy
```

The release builds an immutable image, sends it over SSH, and copies
`docker-compose.yml` to `/etc/gloups-api/compose.yaml`. It then backs up
PostgreSQL, starts the new image, and records it in `release.env`. If the new
image fails its health check, the previous one comes back. The guest needs no
registry token or checkout.
