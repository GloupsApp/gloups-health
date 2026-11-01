# Mobile observability

`@gloups/mobile-observability` owns Gloups' existing operational telemetry and
privacy-preserving crash reporting. It keeps the first-party event contract,
bounded retry queue, JavaScript/native sanitizers and release artifact tooling
together. The consuming app supplies configuration and calls the returned
runtime functions at its lifecycle boundaries.

| Public export                                     | Purpose                                                                                       |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `@gloups/mobile-observability`                    | Queue, allowlisted fetch observer, outcome mapping, release helper, clock and crash sanitizer |
| `@gloups/mobile-observability/telemetry`          | Explicit React Native telemetry factory                                                       |
| `@gloups/mobile-observability/crashes`            | Explicit Sentry runtime factory                                                               |
| `@gloups/mobile-observability/release`            | Release helper available from source before Expo prebuild                                     |
| `@gloups/mobile-observability/expo`               | Sentry release configuration and native crash privacy plugin                                  |
| `@gloups/mobile-observability/compose-sourcemaps` | Hermes composition hook preserving Metro debug IDs                                            |
| `@gloups/mobile-observability/upload-artifacts`   | Private operator uploader source                                                              |

Declare the package as a `workspace:*` dependency. Keep the pinned Sentry,
React Native and React peer dependencies in the app; Expo is required for the
config plugin. Runtime entry points provide compiled ESM and declarations, with
source conditions for Metro. Build through Vite Task to compile contracts first.
The Expo/release exports and CLI tools use source so EAS prebuild can run before
the app's post-install compilation hook. They use the repository's pinned Node.

```ts
import { createMobileTelemetry } from "@gloups/mobile-observability/telemetry";

const monitoring = createMobileTelemetry({
  apiUrl: "https://api.example.test",
  enabled: true,
  release: "mobile.synthetic.1",
});

const stop = monitoring.startTelemetry();
monitoring.telemetry("journey", "account_refresh", "success", 120);
// Call stop() when the owning lifecycle unmounts.
```

Use `createCrashReporting({ dsn, enabled, release })` from `/crashes` for sanitized
Sentry initialization and its returned `captureRenderError` callback. Importing
the package does not initialize reporting. The mobile app's
[telemetry adapter](../../apps/mobile/src/telemetry.ts) and
[crash adapter](../../apps/mobile/src/crash-reporting.ts) show Expo configuration.
The event names, operations and outcomes come from `@gloups/contracts`; account
journey call sites remain in the app. No raw URL, account identifier, credential
or health payload may be passed as event data.

Configure `/expo` with `{ dsn, artifactServer, release, organization, project }`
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
`bunx vp run @gloups/mobile-observability#check-unit` for the package alone.
The [observability runbook](../../docs/observability.md) documents queue limits,
privacy requirements, exact-build symbols and native release canaries.
