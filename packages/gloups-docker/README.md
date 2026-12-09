# Gloups Docker

Local development Docker services for Gloups: PostgreSQL and an optional local
telemetry stack. Production deployment lives in [`alchemy.run.ts`](../../alchemy.run.ts)
and deploys to Cloudflare Workers, Neon EU PostgreSQL, EU R2, and Axiom.

| Path                     | Purpose                                           |
| ------------------------ | ------------------------------------------------- |
| `docker-compose.dev.yml` | PostgreSQL, and telemetry under a compose profile |
| `otel-collector/`        | Sends local traces to Tempo and ClickHouse        |
| `alloy/`                 | Sends local container logs to Loki                |
| `grafana/provisioning/`  | Local ClickHouse data source                      |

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

GlitchTip opens on <http://127.0.0.1:8000> for local crash reports.

Point a local Bun API running from source at the collector in its `.env`:

```sh
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT="http://127.0.0.1:4318/v1/traces"
METRICS_HOST="0.0.0.0"
METRICS_PORT="9464"
```

`telemetry-down` stops the stack, and `telemetry-reset` deletes its data.
