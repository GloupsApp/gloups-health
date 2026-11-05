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
make -C packages/gloups-docker api-build
make -C packages/gloups-docker api-up
```

The API answers on port 4345, after a one-off `migrate` container has run. Set
`PLATFORM` and `TAG` to build for another target, and `API_IMAGE` to run a
published image.
