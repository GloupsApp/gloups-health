# Observability package

`@gloups/shared` exports mobile integrations under `/observability`. The app
passes Expo configuration and calls the runtime at its lifecycle boundaries.

| Subpath                           | Use                                                               |
| --------------------------------- | ----------------------------------------------------------------- |
| `/mobile`                         | Runtime-independent queue, fetch observer, timing, and sanitizers |
| `/mobile/telemetry`               | `createMobileTelemetry` for first-party operations                |
| `/mobile/crashes`                 | `createCrashReporting` for sanitized Sentry events                |
| `/mobile/posthog`                 | `createProductAnalytics` for anonymous screen views               |
| `/mobile/expo`, `/mobile/release` | Expo config plugin and release helpers available during prebuild  |
| `/mobile/compose-sourcemaps`      | Hermes map composition that preserves Metro debug IDs             |
| `/mobile/upload-artifacts`        | Operator uploader source                                          |

```ts
import { createMobileTelemetry } from "@gloups/shared/observability/mobile/telemetry";

const monitoring = createMobileTelemetry({
  apiUrl: "https://api.example.test",
  enabled: true,
  release: "mobile.synthetic.1",
});

const stop = monitoring.startTelemetry();
monitoring.telemetry("journey", "account_refresh", "success", 120);
// Call stop() when the owning lifecycle unmounts.
```

The app's [telemetry adapter](../../gloups-mobile/src/telemetry.ts),
[crash adapter](../../gloups-mobile/src/crash-reporting.ts), and
[PostHog adapter](../../gloups-mobile/src/posthog.ts) show how to pass
configuration. Supply only allowlisted names and values from the contracts.
Use the Expo plugin during clean prebuilds when adding or removing crash
configuration. The composition hook reads
`GLOUPS_OBSERVABILITY_ARTIFACT_DIR` to select the app's output directory.

Declare `@gloups/shared` with `workspace:*`. Keep the React Native, Sentry,
and PostHog peers and required Expo SDK modules in the app for native
autolinking. The Nx build compiles contracts before observability. Run
`bun run test:mobile:unit` for the package and app, or
`bun run nx run gloups-shared:test:unit` for the package alone.

`gloups-observability-stage <app-root>` stages private release artifacts.
From an authorized upload host, set `SENTRY_URL`, `SENTRY_ORG`,
`SENTRY_PROJECT`, and `SENTRY_AUTH_TOKEN` in the process environment.
Run `bun run --cwd packages/gloups-mobile observability:upload-artifacts /path/to/platform-artifacts`
from the repository root. See the
[release runbook](../../../docs/observability.md#mobile-distribution-and-release-artifacts)
and the [PostHog guide](../../../docs/posthog.md).
