# Observability

`@gloups/observability` groups Gloups' observability integrations by runtime.
The mobile implementation lives under `mobile/`, including direct screen capture
in `mobile/posthog/`, first-party operational telemetry, crash sanitizers and
release artifact tools. The consuming app supplies configuration and calls the
returned runtime functions at its lifecycle boundaries. Shared configuration can
live alongside platform integrations when it has common consumers.

| Public export                                     | Purpose                                                                                       |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `@gloups/observability/mobile`                    | Queue, allowlisted fetch observer, outcome mapping, release helper, clock and crash sanitizer |
| `@gloups/observability/mobile/telemetry`          | Explicit React Native telemetry factory                                                       |
| `@gloups/observability/mobile/crashes`            | Explicit Sentry runtime factory                                                               |
| `@gloups/observability/mobile/posthog`            | Explicit PostHog factory for allowlisted anonymous screen events                              |
| `@gloups/observability/mobile/release`            | Release helper available from source before Expo prebuild                                     |
| `@gloups/observability/mobile/expo`               | Sentry release configuration and native crash privacy plugin                                  |
| `@gloups/observability/mobile/compose-sourcemaps` | Hermes composition hook preserving Metro debug IDs                                            |
| `@gloups/observability/mobile/upload-artifacts`   | Private operator uploader source                                                              |

Declare the package as a `workspace:*` dependency. Keep the pinned Sentry,
React Native and React peer dependencies in the app; Expo is required for the
config plugin. The package owns the pinned PostHog SDK dependency; keep its Expo
peer modules as direct app dependencies for native autolinking. Runtime entry
points provide compiled ESM and declarations, with source conditions for Metro.
The `/mobile` helper export has no native runtime imports; SDK initialization
uses the explicit mobile subpaths. The package has no root runtime export.
Build through Vite Task to compile contracts first.
The Expo/release exports and CLI tools use source so EAS prebuild can run before
the app's post-install compilation hook. They use the repository's pinned Node.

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

Use `createCrashReporting({ dsn, enabled, release })` from `/mobile/crashes` for sanitized
Sentry initialization and its returned `captureRenderError` callback. The mobile app's
[telemetry adapter](../../apps/mobile/src/telemetry.ts) and
[crash adapter](../../apps/mobile/src/crash-reporting.ts) show Expo configuration.
The event names, operations and outcomes come from `@gloups/contracts`; account
journey call sites remain in the app. No raw URL, account identifier, credential
or health payload may be passed as event data.

Use `createProductAnalytics` from `/mobile/posthog` for direct screen capture. Supply
`enabled`, `environment`, `host`, `token`, `platform` and `release`; its returned
`captureScreen` and `flush` functions hide the SDK client. `ProductAnalyticsOptions`
and `ProductScreen` are public types. The implementation under `mobile/posthog/`
owns the fixed label schema, final event-envelope filtering and bounded in-memory
delivery. It emits only `$screen` events with per-event UUID identities. The
mobile app's [PostHog adapter](../../apps/mobile/src/posthog.ts) reads Expo
configuration, and its route mapping stays in the app. Operational
`MOBILE_EVENT` reports continue through `/mobile/telemetry` and the API. See the
[PostHog runbook](../../docs/posthog.md#direct-react-native-screen-analytics)
for privacy limits and native release requirements.

Configure `/mobile/expo` with `{ dsn, artifactServer, release, organization, project }`
when crash reporting is enabled. The plugin validates public ingestion and
private artifact URLs, configures the pinned Sentry plugin, and installs the
Swift/Kotlin sanitizers and symbol hooks. Use clean prebuilds when adding or
removing it.

The `gloups-observability-stage <app-root>` command stages release artifacts.
`gloups-observability-upload <artifact-root>` performs the server-side upload;
operators should use the existing
[private upload helper](../../tools/upload-mobile-observability.sh), which
validates locally before transferring artifacts to the isolated server job.
The app keeps a small composition-hook adapter to supply its artifact directory.
The package composition hook requires `GLOUPS_OBSERVABILITY_ARTIFACT_DIR` so it
cannot accidentally stage artifacts inside the package.

Run `bun run test:mobile:unit` to test package behavior and app integration, or
`bunx vp run @gloups/observability#check-unit` for the package alone.
The [observability runbook](../../docs/observability.md) documents queue limits,
privacy requirements, exact-build symbols and native release canaries.
