# Acceptance tests

Run commands from the repository root. API and mobile acceptance tests use
Army's `e2e` runner; keep Node's test runner for unit and architecture checks.
Read the [API](../apps/api/AGENTS.md) or
[mobile](../apps/mobile/AGENTS.md) guidance when changing their behavior.

## API journeys

- `bun run test:api` builds the API and test fixtures, then runs
  [`api/config.ts`](api/config.ts). `bun run test:integration` is its alias.
  Docker must be running.
- Use the engine-free API target, `fetch`, and schema/value matchers. Keep
  fixture-sharing journeys in serial groups; the runner uses one worker.
- Reuse [`api/harness.ts`](api/harness.ts) for disposable PostgreSQL, compiled
  API processes, the synthetic inbox, and optional provider fixtures. Keep
  paths independent of the runner's working directory.
- Clean up only the fixture's own processes, container, and volumes, including
  after failures. Use synthetic identities and generated credentials.
- Schema changes need persistence journeys that exercise reviewed migrations
  against existing rows and verify new writes.

## Native journeys

- `bun run test:mobile:ios` and `bun run test:mobile:android` generate synthetic
  credentials and select a target from [`mobile/config.ts`](mobile/config.ts).
  They require the local API, inbox, Metro on port 8085, and an installed native
  debug build configured for that port. See [local setup](../README.md#run-locally)
  and the [mobile README](../apps/mobile/README.md).
- `bun run test:providers:ios` and `bun run test:providers:android` start the
  disposable API/provider harness and Metro themselves. They require Docker,
  the native debug build, and an available target device; free Metro port 8085
  before starting them.
- Select devices with `GLO5_IOS_DEVICE` or `GLO5_ANDROID_DEVICE`. Preserve device
  data and keychains; never erase a simulator or reset its keychain as test
  preparation. Keep Android forwarding and debug-host changes limited to the
  selected test device and app.
- Exercise native callbacks and session persistence through the app. Handle
  system-browser, permission, and password-manager prompts in the journeys.

## Artifacts

Keep reports and traces under the ignored `api/.e2e` and `mobile/.e2e`
directories. Do not commit generated reports, real account credentials, or
captured personal data. `web/` is a placeholder without a configured runner.
