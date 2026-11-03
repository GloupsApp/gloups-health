# PostHog and Grafana

PostHog receives anonymous operation outcomes and mobile screen views.
Use Prometheus for complete server request rates, Loki for safe logs,
Tempo for server traces, and GlitchTip for mobile crashes.

## Event paths

| Capture        | Route                                                                  |
| -------------- | ---------------------------------------------------------------------- |
| API events     | Nest's request hook and one bounded `posthog-node` client per app      |
| `MOBILE_EVENT` | First-party mobile queue to the API, then the API's existing exporters |
| `$screen`      | Explicit mobile PostHog factory directly to the ingestion origin       |

The API uses server-generated request IDs for correlation. It strips
unknown fields, disables GeoIP and person profiles, and omits client
identity headers, raw URLs, and exception text. Export is best effort
and independent of Nest severity filtering. The queue holds at most
1,000 events, flushes in batches of 20 or every 10 seconds, and has
bounded retries and shutdown. At the deadline, active delivery aborts.

## Configuration

Set both `POSTHOG_PROJECT_TOKEN` and `POSTHOG_HOST` in the API's ignored
`.env.local` or production `/etc/gloups-api/secrets.env`. Use the project's
ingestion token and regional origin, `https://eu.i.posthog.com` for Gloups.
Blank values disable export. A partial pair fails startup. Use an HTTPS
origin in production and loopback HTTP for a synthetic collector.

### Direct React Native screen analytics

Set both `EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN` and
`EXPO_PUBLIC_POSTHOG_HOST` in the ignored mobile environment or EAS
production environment. Use ingestion settings and keep personal API
keys out of the app. Build a new native release with the required Expo
peer modules. Development builds and incomplete or invalid settings
disable screen capture.

[`src/product-screen.ts`](../apps/mobile/src/product-screen.ts) maps static
Router segments to `account`, `verified`, `reset-password`, and
`auth-complete`. The `account` label also covers the authenticated Today
and Settings routes. The
[mobile adapter](../apps/mobile/src/posthog.ts) passes Expo configuration
to [the package factory](../packages/observability/mobile/posthog/index.ts).

The factory rebuilds the final queued envelope after SDK enrichment so
the event UUID becomes the distinct ID. Its bounded in-memory queue
flushes on the SDK lifecycle, and unsent events are lost on process exit.
The transport omits cookies. Keep raw route parameters, device and session
identifiers, screen content, and account data out of events. Replay,
autocapture, flags, surveys, push, and error capture stay disabled.

## Interpret events

| Event                                                         | What it measures                                                                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `API_STARTED`                                                 | API startup with environment, service, and release                                                            |
| `HTTP_COMPLETED`, `HTTP_ABORTED`                              | Sampled request outcomes, bounded routes, duration, status, request and trace IDs                             |
| `API_FAILURE`, `AUTHENTICATION_FAILURE`, `API_STARTUP_FAILED` | Standalone failures with safe component and error categories                                                  |
| `DEPENDENCY_COMPLETED`, `AUTH_EMAIL_DELIVERY_FAILED`          | Standalone dependency and email outcomes                                                                      |
| `MOBILE_EVENT`                                                | Accepted anonymous client report with platform, client release, event time, and optional `related_request_id` |
| `$screen`                                                     | Anonymous mobile view with `$screen_name`, platform, release, and `analytics_source=react-native`             |

Request failures and dependency outcomes can be recorded inside the
final HTTP event. Include these events when investigating a failure.
PostHog excludes readiness and telemetry-ingress HTTP events. Use
`environment=production` for production. Synthetic local events use
`environment=test`. For mobile operation timing, filter
`mobile_name=journey`. For queue loss, sum `count`.

API distinct IDs can correlate evidence for one request. Other distinct
IDs are per event. Screen views and operation outcomes measure different
populations. These events cannot establish unique people, account funnels,
retention, or revenue attribution.

## Investigate a failure

1. Find an event by environment, operation, platform, release, and time.
   Use the [PostHog dashboard](https://eu.posthog.com/project/313011/dashboard/1075236).
2. Copy the `request_id` or `related_request_id`. Search Loki using a narrow
   window and the safe service and environment labels. Use the read-only
   [Grafana MCP](grafana-mcp.md) or the
   [Grafana dashboard](http://localhost:3000/d/gloups-full-stack?from=now-6h&to=now&var-environment=production).
3. Follow the API event's `trace_id` in Tempo. Check database readiness,
   pool pressure, dependency failures, and release changes. See the
   [incident queries](observability.md#investigate-an-incident).

Mobile reports refer to the observed operation's request ID. A journey
summary may lack one. Nearby HTTP events for the same operation,
platform, and release can give approximate context. Trace sampling and
retention can leave gaps. Direct screen events have no request IDs.

## Verify delivery

Run `bun run test:observability` and `bun run test:api` for server changes.
The synthetic collector exercises filtering, timestamps, concurrency, and
shutdown. Run `bun run test:mobile:unit` for app and package changes.
Verify the SDK wire payload and check a rebuilt app on iOS and Android
after native capture changes.

After deploying the API, verify a synthetic operation in PostHog and
correlate it through Loki and Tempo. Use an explicit canary release and
report the observed outcome. Disable server export by clearing both
variables and restarting the API. Grafana collection continues separately.

See the dated [API integration evidence](research/2026-11-01-posthog-integration.json)
and [native screen canaries](research/2026-11-01-posthog-react-native.json)
for previous controlled checks.
