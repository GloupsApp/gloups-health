# Gloups Docker

Docker files for Gloups: local services, a local telemetry stack, and an API image
and Compose file that run on any Docker host.

| Path                     | Purpose                                            |
| ------------------------ | -------------------------------------------------- |
| `docker-compose.dev.yml` | PostgreSQL, and telemetry under a compose profile  |
| `docker-compose.yml`     | The API as it is deployed                          |
| `gloups/Dockerfile`      | The API and web images                             |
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

GlitchTip opens on <http://127.0.0.1:8000> for crash reports, on the version
deployed in `gloups/infra`. Register a local account there.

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

`CI Docker` builds this image on changes to it, starts this Compose file, and
checks that the API answers.

## Run the web image

The same Dockerfile builds [gloups-web](../gloups-web/README.md), which the
Compose file runs as the `web` service, on port 4346, under the `web` profile:

```sh
make -C packages/gloups-docker web-build GLOUPS_API_URL=https://api.gloups.app TAG=<tag>
WEB_IMAGE=gloups-web:<tag> docker compose -f packages/gloups-docker/docker-compose.yml \
  --profile web up --detach --no-deps web
```

`GLOUPS_API_URL` and `GLOUPS_SOCIAL` are fixed in the image at build time, and
the image carries them as the labels `app.gloups.web.api-url` and
`app.gloups.web.social`. A bare `up` never starts `web`, so a host that serves
only the API needs no change.

## Build the release images

For each push to `main` that changes the API, the web, or their images, and for
each manual run, `CI Docker` leaves two images in the CI runner's Docker, tagged
with the commit's full SHA:

- `gloups-api:<sha>`, the API image it checked.
- `gloups-web:<sha>`, built from the same commit.

Both carry `org.opencontainers.image.revision=<sha>`, and the job summary lists
their image IDs. Pull requests build the API image only and keep no release
image.

The web image is built with two repository variables, and the run fails if
either is empty:

| Variable         | Value                                               |
| ---------------- | --------------------------------------------------- |
| `GLOUPS_API_URL` | Where the browser reaches the API                   |
| `GLOUPS_SOCIAL`  | The social sign-ins the web offers, comma-separated |

To build the images for a commit the path filter skipped, or again after the
runner lost them, run the workflow by hand with the commit's full SHA:

```sh
gh workflow run "CI Docker" -f revision=<sha>
```

## Deploy the API

This package stays free of anything about a particular server. `gloups/infra`
owns where the API runs: its Ansible inventory holds each host's secrets, a
Compose override for what that host needs, and the record of what is deployed.
