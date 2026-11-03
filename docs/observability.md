# Gloups observability

Use Grafana to investigate API and mobile operation failures. Use GlitchTip
for mobile crashes and [PostHog](posthog.md) for anonymous operation and
screen events. Access production data through the read-only
[Grafana MCP](grafana-mcp.md) or the private Grafana browser connection.

## Investigate an incident

1. Record the environment, release, time window, and user operation.
   Check traffic and the deployed API revision in `gloups_api_build_info`.
2. Use Prometheus to confirm datasource freshness, expected targets,
   request outcomes, and dependency health. Compare the same routes,
   platforms, and traffic windows.
3. Follow a bounded sample of request IDs to Loki and trace IDs to Tempo.
   For a crash, use the mobile release and its exact-build symbols.
4. Reproduce with synthetic data. After rollout, repeat the same queries
   and confirm the affected operation. Keep observations and hypotheses
   separate, and record query expressions and timestamps.

Use the Prometheus datasource UID `gloups-prometheus`. Run each query
separately. Check missing targets as well as failed scrapes.

| Check                                                   | PromQL                                                                                           |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Failed scrapes                                          | `up == 0`                                                                                        |
| Missing API target                                      | `absent(up{job="gloups-api"})`                                                                   |
| Sample age in seconds                                   | `time() - timestamp(up)`                                                                         |
| Dependency outcomes, including failures behind HTTP 200 | `sum by (dependency, operation, outcome) (increase(gloups_api_dependency_operations_total[1h]))` |
| Unexpected failures, even below ratio alert thresholds  | `sum by (component, error_kind) (increase(gloups_api_failures_total[15m]))`                      |
| Anonymous mobile reports                                | `sum by (platform, name, operation, outcome) (increase(gloups_mobile_events_total[1h]))`         |

Search Loki in a narrow time window with the known request ID.

```logql
{service="gloups-api", environment="production"}
  | json
  | request_id="<server-generated-request-id>"
```

Follow `trace_id` to Tempo for HTTP, PostgreSQL, and email work. The
mobile client can report the server's request ID. It does not start a
native-to-server trace. See [PostHog correlation](posthog.md#investigate-a-failure).

## Signal paths and ownership

| Signal                                       | Destination                                          | Use                                                                |
| -------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------ |
| API counters and histograms                  | Private Prometheus listener on loopback port 9464    | Request rate, latency, dependency outcomes, and database readiness |
| Safe API JSON and OTLP spans                 | Guest Alloy to private Loki and Tempo gateways       | Request evidence and server-side traces                            |
| Bounded mobile operation events              | `/api/telemetry/mobile` to API metrics and safe logs | Anonymous journey and HTTP outcomes                                |
| Sanitized JavaScript and native crashes      | Public Sentry ingestion routes to private GlitchTip  | Crash diagnostics by exact release                                 |
| Host, guest, container, and database metrics | Prometheus exporters                                 | Runtime capacity and saturation                                    |
| Prometheus alerts                            | Alertmanager to Telegram                             | Failure and recovery notifications                                 |

This repository owns instrumentation, schemas, sanitizers, and the Grafana
MCP launcher. [Gloups infra](https://github.com/GloupsApp/infra) owns the
collectors, gateways, observability VM, dashboards, retention, and alerts.
Prometheus and Grafana run on `srv1`. The API and telemetry storage use
separate VMs on that host. The API sends OTLP to guest loopback port 4318.
Crash administration and artifact upload use the private gateway.

The API metrics listener owns its registry and closes with Nest. Set
`METRICS_PORT` to change the loopback port. Binding failure stops startup.
The public API port serves `/healthz`, which checks the database. The
private `gloups_api_database_ready` metric checks it on each scrape.
With the API running locally, use
`curl --fail http://127.0.0.1:9464/metrics`.

Request metrics use bounded `method`, `route`, and `status_code` labels.
Unknown URLs use `unmatched` and reset tokens become `:token`.
Request IDs, trace IDs, and mobile release details belong in structured
records. Keep them out of frequent metric labels.

## API logging

`ApiLogger` extends Nest's `ConsoleLogger` and writes only the operational
scalar schema. The collector requires top-level `observability: true`
and reconstructs the allowed fields before shipping to Loki. Coordinate
new fields with the collector.

Each request accumulates safe failure and dependency context and emits one
final event on completion or disconnect. Failures and dependency outcomes
outside a request use standalone events. Successful readiness logs are
suppressed unless slow. Keep the bounded route and server-generated IDs.

| Setting                   | Default | Effect                                                                         |
| ------------------------- | ------- | ------------------------------------------------------------------------------ |
| `LOG_LEVEL`               | `log`   | Nest severity threshold. The default emits INFO and excludes debug and verbose |
| `LOG_SUCCESS_SAMPLE_RATE` | `1`     | Fraction of successful fast requests to retain, from `0` to `1`                |
| `LOG_SLOW_REQUEST_MS`     | `1000`  | Positive latency threshold in milliseconds for bypassing success sampling      |

HTTP 4xx and 5xx responses, recorded failures, dependency failures,
disconnects, and slow requests bypass success sampling. Nest severity
filtering still applies. Metrics and trace sampling run independently.

## Data boundaries

- Keep identities, credentials, health values, bodies, raw URLs, headers,
  arbitrary error text, and full stacks out of logs and traces. Retain only
  the safe error category and first owned source location for unexpected
  failures. Trace export removes SQL text, parameters, and arbitrary span
  data. Raw PostgreSQL logs stay outside the collector.
- Mobile ingress accepts at most 20 events and 16 KiB per batch. The API
  bounds read time, per-source and global admission, and retained rate-limit
  entries. IPs are transient admission keys. Treat client reports as
  anonymous, untrusted operational evidence.
- The mobile queue holds 100 events in memory, sends at most 20 per batch,
  expires events after an hour, and drops after five failed attempts. It
  omits cookies and reports losses after delivery recovers. App termination
  loses unsent operations. Capture failures cannot change app outcomes.
- JavaScript, Swift, and Kotlin crash callbacks rebuild reports from
  diagnostic frames and debug IDs. Keep attachments, context, error
  messages, device and account identity, screenshots, and replay disabled.
  Android cached-outbox attachments can bypass callbacks.

## Interpret measurements

An HTTP response measures server work. Use mobile journey completion to
measure whether the app reached its intended state. Use `name="journey"`
for journey durations and `name="http"` for client request timing. JavaScript
first-frame time begins at telemetry module load. Foreground loop delay
measures JavaScript turns. Email acceptance measures provider handoff.
Database readiness measures the live connection path.

Candidate objectives for representative beta traffic are 99.9% API
availability over 30 days, 99% of eligible account API requests within one
second, and 99% of supported account access attempts reaching the ready
state. Also verify visibility of email delivery failures and end-to-end
alert delivery. These are proposed targets.

Exclude readiness, telemetry ingress, diagnostics, and scanner traffic
from customer ratios. Separate expected invalid credentials, cancellations,
and retired requests from unexpected failures. Show counts beside ratios.
Zero traffic or missing series leaves the result unknown. Aggregate
histogram buckets before computing a percentile.

Prometheus retention is configured for 30 days with a 10 GB cap. Initial
retention is seven days for Loki, three days for Tempo, and fourteen days
for crashes. Confirm actual coverage before using these windows. The
public HTTPS probe still shares `srv1`'s physical failure domain. An
independent watchdog requires another host. A pre-deploy database dump
needs off-host storage and restore evidence to support disaster recovery.

## Mobile distribution and release artifacts

The [EAS production profile](../apps/mobile/eas.json) uses the existing
`gloups/gloups` project and `app.gloups.health` identity, with remote
signing and build numbers. Its submit profiles target TestFlight and
Android internal testing.

Configure `EXPO_PUBLIC_RELEASE` with the exact build revision. Set
`EXPO_PUBLIC_TELEMETRY_ENABLED=false` to disable operation reporting.
Development builds skip that reporting. For crashes, set these values
before a clean prebuild:

| Setting                        | Value                                                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_CRASH_DSN`        | Public project DSN at `https://<public-key>@api.gloups.app/api/telemetry/crashes/<project-id>` |
| `SENTRY_ORG`, `SENTRY_PROJECT` | Self-hosted GlitchTip organization and project                                                 |
| `SENTRY_URL`                   | Private artifact service origin, such as `http://localhost:3180/` through the operator gateway |

Keep upload credentials on the private server. Use a clean prebuild
when removing the DSN so old native options disappear. Crash reporting
needs a rebuilt native app. EAS compiles the shared packages after
prebuild and sets `SENTRY_DISABLE_AUTO_UPLOAD=true`. Its success hook
stages the bundle, Hermes maps, native symbols, and optional R8 mapping.

From a clean checkout, run in `apps/mobile`:

```sh
mobile_revision=$(git rev-parse HEAD)
eas env:set production --name EXPO_PUBLIC_RELEASE --value "gloups-mobile.$mobile_revision" --visibility plaintext --scope project --non-interactive
eas build --platform all --profile production --freeze-credentials --non-interactive
```

Download and extract the private EAS artifacts. For a local build, copy
the complete platform directory to an immutable release-specific path
after staging finishes. Later builds overwrite the staging directory.
From the repository root, validate and upload each platform's directory.

```sh
bash tools/upload-mobile-observability.sh --check /path/to/observability-artifacts/ios
bash tools/upload-mobile-observability.sh /path/to/observability-artifacts/ios
bash tools/upload-mobile-observability.sh /path/to/observability-artifacts/android
```

`--check` validates locally, including the bundle release and map debug
ID. The helper accepts at most 512 MiB and 4096 regular files, rejects
symlinks, and bounds expanded archives to 2 GiB. The private VM job
requires 4 GiB of free disk. Uploads use the same Cloudflare SSH setup
as Grafana. The server serializes jobs and verifies source processing,
every native debug ID, and the exact R8 mapping UUID before success.
Keep each artifact archive with its release. See the
[upload helper](../tools/upload-mobile-observability.sh) and the
[infra crash service notes](https://github.com/GloupsApp/infra/blob/828dd1515fb7f5a152c4a246e0d71f53a5f03bc4/README.md#full-stack-observability).

Generate synthetic JavaScript and native crashes on both platforms.
Check readable frames from exact-build artifacts and confirm stored
events omit synthetic credentials and private content. Repeat after
SDK, GlitchTip, or native build tooling upgrades.

## Verify alerts and delivery

Create the Telegram bot through `@BotFather` and run:

```sh
bash tools/setup-telegram-alerts.sh
```

The helper reads the token privately, stores it on `srv1`, and checks the
recipient after `/start`. Keep the token out of chat, source, logs, and
command arguments.

Before closing a rollout, use synthetic data to confirm:

- A known request appears in metrics, logs, and traces with the right revision.
- Email delivery failure is visible even when the reset request returns 200.
- Malformed or excessive mobile batches are rejected and auth remains usable.
- Collector downtime leaves auth usable and queues bounded.
- A controlled alert and its recovery reach Telegram.
- Exact-build JavaScript and native crash frames resolve on both platforms.

Restore temporary failures after the checks.

## Dated evidence

- [Baseline](research/2026-11-01-observability-baseline.json) records the pre-rollout targets, dashboard, and coverage gaps.
- [Rollout](research/2026-11-01-observability-rollout.json) records scrape health, Telegram delivery, request correlation, and mobile release crash results.
- [Package canaries](research/2026-11-01-mobile-observability-package-canaries.json) record five local release crash checks across JavaScript, Swift, Kotlin, and NDK.
- [Faro evaluation](research/2026-11-01-faro-evaluation.json) records the published SDK checks and remaining work on cookie exclusion, retry behavior, ingestion, and native symbols. The evaluation ran no native build.
