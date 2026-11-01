# PostHog and Grafana context

Gloups uses PostHog for anonymous operation outcomes across the active Expo
account slice and NestJS API. Grafana remains the operational evidence source:
Prometheus for counters and latency, Loki for sanitized logs, Tempo for server
and PostgreSQL traces, and GlitchTip for mobile crash diagnostics and symbols.

The active implementation covers authentication, provider linking, session
retirement, account refresh and sign-out. The web scaffold has no customer
runtime. Food tracking, health synchronization, coaching and subscriptions are
not implemented journeys; their absence is not an instrumentation regression.

## Event path

```mermaid
flowchart LR
  Expo[Expo account journeys] -->|bounded anonymous batches| API[NestJS observability]
  API -->|explicit allowlisted events| PH[PostHog EU]
  API -->|safe wide events| Loki[Loki]
  API -->|HTTP and PostgreSQL spans| Tempo[Tempo]
  API -->|counters and histograms| Prometheus[Prometheus]
  Loki --> Grafana
  Tempo --> Grafana
  Prometheus --> Grafana
  Expo -->|sanitized crashes and exact symbols| GlitchTip[GlitchTip]
```

The API owns one `posthog-node` client per Nest application. Accepted mobile
events reuse the existing first-party delivery, admission limits and schemas;
no additional mobile SDK or native rebuild is needed. Automatic request context,
exception capture, replay and client autocapture are not enabled by this adapter.
Unknown fields are stripped before export, GeoIP is disabled, and every event
sets `$process_person_profile: false` with an anonymous UUID distinct ID.
No account identity is sent to PostHog.

### Comparison with the NestJS guide

The [PostHog NestJS guide](https://posthog.com/docs/libraries/nestjs) demonstrates
`PostHogInterceptor`, which propagates client session/distinct-ID headers and
captures raw URL, path, user agent and IP metadata. Gloups excludes those fields
under its telemetry privacy policy, so it uses the existing native request hook
and explicitly sanitized capture context instead. The singleton SDK, regional
ingestion host and application shutdown lifecycle still follow the Node SDK
requirements.

Gloups uses Nest's native `NodeAdapter`; the guide's stated adapter verification
covers Express and Fastify. The native adapter therefore has its own
[acceptance coverage](../e2e/api/posthog.e2e.ts) for concurrent request/trace
isolation and shutdown delivery.

PostHog exception capture and session/person-to-span enrichment are optional
features that this bridge leaves disabled. API failures use safe operational
categories, mobile crash diagnostics stay in GlitchTip, and OpenTelemetry spans
stay in Tempo. PostHog receives correlation IDs as event properties; its own
Error Tracking and Tracing interfaces are not configured by this bridge.

## Configuration

Set both API environment variables to enable export:

| Variable                | Value                                                                     |
| ----------------------- | ------------------------------------------------------------------------- |
| `POSTHOG_PROJECT_TOKEN` | Gloups project ingestion token, from project settings                     |
| `POSTHOG_HOST`          | Project's regional ingestion origin, currently `https://eu.i.posthog.com` |

Both unset or blank disables export. A partial pair fails configuration
validation. Production ingestion requires an HTTPS origin without credentials,
paths, query parameters or fragments; local test collectors can use loopback
HTTP. Values belong in ignored `apps/api/.env.local` for local development and
the private `/etc/gloups-api/secrets.env` for the production Compose deployment.
Never put personal PostHog API keys or Grafana service tokens in app settings.

The SDK queue holds at most 1,000 events, flushes in batches of 20 or every
10 seconds, and has bounded request retries and shutdown. Export is best effort;
an unavailable PostHog collector cannot fail an API operation. Delivery is not an
audit log and may drop events during outages, queue overflow or process death.
At the shutdown deadline, active HTTP delivery is aborted and further retry
requests are blocked. Slow or partial collector responses cannot extend that
deadline or print SDK timeout/response text.

## Event contract and interpretation

| Event                                                         | Meaning                                                                       | Useful properties                                                                                                                   |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `API_STARTED`                                                 | API application started                                                       | `environment`, `service`, `release`                                                                                                 |
| `HTTP_COMPLETED`, `HTTP_ABORTED`                              | Completed or disconnected request retained by the operational sampling policy | `route`, `method`, `status_code`, `duration_seconds`, `request_id`, `trace_id`, `outcome`                                           |
| `API_FAILURE`, `AUTHENTICATION_FAILURE`, `API_STARTUP_FAILED` | Standalone failure outside an unsettled request                               | `component`, `error_kind`, safe source coordinates                                                                                  |
| `DEPENDENCY_COMPLETED`, `AUTH_EMAIL_DELIVERY_FAILED`          | Standalone email dependency result                                            | `dependency`, `operation`, `provider`, `outcome`, `duration_seconds`                                                                |
| `MOBILE_EVENT`                                                | Accepted anonymous client report                                              | `mobile_name`, `operation`, `outcome`, `platform`, `release`, `mobile_timestamp`, `duration_seconds`, `count`, `related_request_id` |

API failures and email failures inside a request accumulate on its final HTTP
event. Do not count only standalone failure events when investigating failures.
Readiness and telemetry-ingress HTTP requests are excluded from
PostHog. API success sampling also applies to PostHog HTTP events, independently
of the Nest log severity threshold. Use Prometheus for complete request rates.

For mobile events, `service` is `gloups-mobile`, `release` is the client release,
and the event timestamp is the accepted client timestamp. For API events,
`service` is `gloups-api` and `release` is the immutable API image revision.
`environment` describes the API accepting the report. Keep local synthetic verification
under `environment=test`; production dashboards filter `environment=production`.
Controlled production HTTP probes use the explicit mobile release
`posthog-canary.production.1` and report only the response actually observed.
Mobile reports remain untrusted operational evidence.

An anonymous distinct ID is reused only for correlated request evidence, or
generated per uncorrelated event. Unique users, account funnels, session replay,
retention and revenue attribution cannot be inferred from this stream. Journey
and HTTP durations represent different populations: filter
`mobile_name=journey` when measuring operation duration. For queue-loss reports,
sum `count` rather than counting records. This integration does not establish
canonical business metrics or claimed service objectives.

## Investigation and agent context

Open [Gloups fullstack observability](https://eu.posthog.com/project/313011/dashboard/1075236) and the
[Grafana full-stack dashboard](http://localhost:3000/d/gloups-full-stack?from=now-6h&to=now&var-environment=production).
Grafana requires the private SSH forward described in
[Grafana MCP setup](grafana-mcp.md). Agents use the read-only `grafana` MCP server;
Grafana does not need a public endpoint or a token copied into PostHog.

1. Find a PostHog operation failure by environment, operation, platform and release.
2. Copy its `request_id` (or mobile `related_request_id`).
3. Query Loki narrowly, using its existing selective service/environment labels
   and `| json`, for `request_id` on API records or `related_request_id` on mobile
   records. Use the request's timestamp to bound the search.
4. Follow the matching API wide event's `trace_id` to Tempo. Direct API events
   also carry `trace_id` and `span_id` when a valid active trace exists.
5. Check dependency outcomes, database readiness, pool pressure, host/container
   resources and release changes in Grafana. Use exact-build GlitchTip symbols
   for mobile crashes.

Mobile events never inherit the telemetry upload request's trace or request ID;
their correlation points to the original observed operation. A journey summary
may not have a request ID. Look at its adjacent HTTP evidence using the same
operation, platform, release and narrow time window; this is approximate, not
an identity join. Trace sampling and retention can make a trace unavailable.

Use the repository as the durable architecture and privacy context. The
PostHog dashboard's agent context links here and to the canonical
[observability runbook](observability.md). The dashboard supplies operational
charts; it is not a replacement for source-controlled instructions or a catalog
of governed business metrics. No PostHog context-wiki access is required.

## Verification and rollout

The [setup evidence](research/2026-11-01-posthog-integration.json) records the
connected project/dashboard, Grafana baseline, three live synthetic test events
and the production release. API revision
`27bf4f36c56a528bb3b81a63ff99dbb2a3d41879` is deployed. A controlled anonymous
HTTP probe and its accepted mobile report appeared in PostHog and Loki with the
same request ID; the API trace resolved in Tempo with the matching release.
Post-release checks found 16 healthy targets, database readiness and zero firing
alerts. This controlled check does not establish production reliability.
Verification against the NestJS guide also used synthetic client identity
headers and a private query marker: those values were absent from PostHog,
while the server-generated request ID still linked the API and mobile reports.

Run `bun run check`, `bun run typecheck`, `bun run check:boundaries`,
`bun run test:observability`, `bun run test:http`, `bun run test:api` and
`bun run api:build`.
The adapter tests use a synthetic local collector and check privacy filtering,
anonymous correlation, timestamps, error isolation and shutdown delivery.

Before a production rollout, add the configuration pair to the private API
environment and deploy an immutable image using the normal API deployment
process. Verify new production events in PostHog and request/log/trace correlation
in Grafana. Roll back event export by clearing both variables and restarting the
API. Grafana collection continues independently.

SDK reference: [PostHog Node.js](https://posthog.com/docs/libraries/node) and
[anonymous server events](https://posthog.com/docs/product-analytics/capture-events#advanced-anonymous-vs-identified-events).
