# Expo mobile app

Use [Expo Router](https://docs.expo.dev/router/introduction/) for routes,
layouts, and deep links in `src/app`. Keep authentication, client state, and
business logic outside the route directory. The app targets iOS and Android.
The Storybook catalog also runs on web.

## Use Expo's native integrations

- Use Expo app config and config plugins for native settings. Generate
  native projects with prebuild and rebuild after native dependency or
  plugin changes. Check SDK compatibility from `packages/gloups-mobile` with
  `CI=true bunx expo install --check`.
- Import schemas and feature clients from `@gloups/shared/contracts` and
  `@gloups/shared/contracts/client`. Use Expo UI through `@gloups/ui`, with
  native tabs in the route layout. Verify touch targets, large text,
  appearance, VoiceOver, and TalkBack in native builds.
- Keep the app, Bun tests, and Storybook in separate TypeScript projects.
  Set `EXPO_PUBLIC_API_URL` for app builds and use HTTPS for releases.

## Preserve session and Companion behavior

- Use Better Auth's Expo client with SecureStore. Send its cookies explicitly
  with `credentials: "omit"`. Check session retirement before and after
  decoding a response. Confirm local credential clearing even when remote
  sign-out fails.
- Use the system browser for provider sign-in and linking. Verify the
  unpredictable callback for each attempt and check the current session.
  Keep provider secrets on the API.
- Preserve the `verified`, `reset-password`, and `auth-complete/<attempt>`
  routes under `gloups-health://` on launch and while running. Let
  `+native-intent` hand warm provider callbacks to WebBrowser so Router
  leaves the waiting screen mounted.
- Keep Companion requests tied to the active account and retire in-flight
  work on session changes. Use the current storage decision and revision
  values. Keep a pending command's ID stable while reconciling its outcome.

## Keep capture and Storybook separate from app behavior

- Emit allowlisted operations through [`src/telemetry.ts`](src/telemetry.ts)
  and fixed screen labels through [`src/posthog.ts`](src/posthog.ts).
  Keep `MOBILE_EVENT` on the API path. Use the
  [package guide](../gloups-shared/observability/AGENTS.md) for privacy
  and delivery changes and the
  [release runbook](../../docs/observability.md#mobile-distribution-and-release-artifacts)
  for native crash and symbol checks.
- Keep Storybook behind `STORYBOOK_ENABLED=true`. Use the public UI exports,
  explicit Hosts, and native documentation stories. Keep component stories
  under `.rnstorybook/stories/components/<function>` with titles like
  `Inputs/Button`. Generate `storybook.requires.ts` with the existing tasks.

## Choose checks

| Change                                    | Root command               |
| ----------------------------------------- | -------------------------- |
| App development on port 8085              | `bun run mobile:dev`       |
| App export                                | `bun run mobile:build`     |
| Session, Companion, or telemetry behavior | `bun run test:mobile:unit` |
| Catalog development on port 8086          | `bun run storybook:dev`    |
| Catalog export                            | `bun run storybook:build`  |

For native auth changes, run the relevant [native journeys](../gloups-e2e/AGENTS.md).
See [mobile setup](README.md) for development builds and Storybook.
