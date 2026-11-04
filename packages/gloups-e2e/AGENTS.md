# Acceptance tests

Use Army's `e2e` runner for API and mobile acceptance. Use Node's test runner
for unit and architecture checks.

## API

- Run `bun run test:api` with Docker running. It builds the API and fixtures
  and uses [`api/config.ts`](api/config.ts). `test:integration` is an alias.
- Reuse [`api/harness.ts`](api/harness.ts) for disposable PostgreSQL, the compiled
  API, the synthetic inbox, and provider fixtures. Use the engine-free API target,
  `fetch`, and schema and value matchers. Run shared fixtures in serial groups.
- Resolve paths independently of the runner's working directory. Clean up
  only fixture-owned resources, including after failures.
- Exercise reviewed migrations against existing rows and verify new writes.

## Native

- Start the local API, a test inbox, and Metro on 8085. Install the matching native
  debug build, then run `bun run test:mobile:ios` or `bun run test:mobile:android`.
  See [device setup](../gloups-mobile/README.md#run-native-acceptance-tests).
- Select a device with `GLO5_IOS_DEVICE` or `GLO5_ANDROID_DEVICE`. Preserve
  device data and keychains. Limit forwarding and debug-host changes to the
  selected device and app.
- Exercise callbacks and session persistence through the app. Handle system
  browser, password-manager, and permission prompts. For provider flows, use
  dedicated test identities and a registered HTTPS API. See
  [provider setup](../../docs/api-operations.md#apple-google-and-linked-methods-glo-6).

Keep generated reports and traces in ignored `api/.e2e` and `mobile/.e2e`
directories. Use synthetic accounts and generated credentials.
