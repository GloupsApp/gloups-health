# Observability package

`@gloups/observability` supplies mobile integrations. The app passes Expo
configuration and calls the runtime at its lifecycle boundaries.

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
import { createMobileTelemetry } from "@gloups/observability/mobile/telemetry";

const monitoring = createMobileTelemetry({
  apiUrl: "https://api.example.test",
  enabled: true,
  release: "mobile.synthetic.1",
});

const stop = monitoring.startTelemetry();
monitoring.telemetry("journey", "account_refresh", "success", 120);
// Call stop() when the owning lifecycle unmounts.
```

The app's [telemetry adapter](../../apps/mobile/src/telemetry.ts),
[crash adapter](../../apps/mobile/src/crash-reporting.ts), and
[PostHog adapter](../../apps/mobile/src/posthog.ts) show how to pass
configuration. Supply only allowlisted names and values from the contracts.
Use the Expo plugin during clean prebuilds when adding or removing crash
configuration. The composition hook reads
`GLOUPS_OBSERVABILITY_ARTIFACT_DIR` to select the app's output directory.

Add the package with `workspace:*`. Keep the React Native and Sentry peers
and required Expo SDK modules in the app for native autolinking.
Use Vite Task to build contracts before this package. Run
`bun run test:mobile:unit` for the package and app, or
`bunx vp run @gloups/observability#check-unit` for the package alone.

`gloups-observability-stage <app-root>` stages private release artifacts.
Use the [release runbook](../../docs/observability.md#mobile-distribution-and-release-artifacts)
to validate and upload them. See [PostHog](../../docs/posthog.md) for direct
screen capture and API event configuration.
