# Mobile observability

This package owns the first-party mobile telemetry protocol adapters, bounded
delivery, crash privacy policy, Expo plugin and release artifact tools. It uses
the schemas in `@gloups/contracts`; it is not a general analytics SDK.

- Consumers supply API URL, release, DSN and enabled flags explicitly. Keep Expo
  environment reads and application lifecycle composition in the consuming app.
- Keep the root export free of native runtime imports. React Native and Sentry
  initialization belong to `/telemetry` and `/crashes` and must remain explicit.
- Preserve the event allowlist, cookie exclusion, queue bounds, retry windows
  and loss reporting. Telemetry failures must not change application outcomes.
- Rebuild crash events from diagnostic fields on JavaScript, Swift and Kotlin.
  Keep arbitrary context, error text, credentials and attachments out. Preserve
  source-map IDs, native symbol identifiers and exact-build matching.
- `/expo` and `/release` expose source for clean Expo prebuild before package
  compilation. Keep native privacy templates beside the plugin. Runtime exports
  provide compiled ESM/declarations and Metro source conditions.
- Keep native SDK versions aligned with the consumer's direct dependencies for
  autolinking. Native projects and symbol artifacts remain generated output;
  production upload credentials stay on the private server.

Run `bun run typecheck`, `bun run check`, `bun run test:mobile:unit` and
`bun run mobile:build` from the root. Package tests run through
`bunx vp run @gloups/mobile-observability#check-unit` and use public exports.
Native mocks run in a separate process so they cannot alter other test suites.
Plugin/tooling changes also need synthetic Expo prebuild and artifact checks;
SDK/native behavior changes need rebuilt apps and the release crash canaries in
the [runbook](../../docs/observability.md).
