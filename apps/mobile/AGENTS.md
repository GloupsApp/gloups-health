# Mobile

Expo Router owns routes under `src/app`; keep account and authentication logic
outside that directory. The application targets iOS and Android. Web is enabled
for the Storybook catalog only.

## Boundaries and session handling

- Import shared schemas from `@gloups/contracts`, the account client from
  `@gloups/contracts/client`, and presentation primitives from `@gloups/ui`.
- Keep authentication in Better Auth's Expo client and credentials in
  SecureStore. Send its cookies explicitly with `credentials: "omit"`; do not
  switch to the platform cookie jar.
- Preserve session retirement checks before and after response decoding so
  delayed HTTP or browser responses cannot restore credentials after sign-out.
  Clear local credentials even when remote revocation is unconfirmed, and
  verify that clearing succeeded before reporting local sign-out.
- Provider sign-in and explicit linking use the system browser and an
  unpredictable callback path per attempt. Validate the returned callback and
  current session before accepting it. Credentials stay on the API.
- Preserve `gloups-health://verified`, `gloups-health://reset-password`, and
  `gloups-health://auth-complete/<attempt>` routing on launch and while open.
  Let WebBrowser own warm provider callbacks through `+native-intent` so Router
  does not remount the waiting screen and lose its result. Cold provider
  callbacks retain their route; callback validation and session retirement stay
  in the authentication client.
- `EXPO_PUBLIC_API_URL` is required for app builds; release builds require HTTPS.
- Keep native application, Bun tests, and Storybook in their separate TypeScript
  projects so browser/test declarations do not leak into native code.

## Operational telemetry

- Emit allowlisted operations through the `src/telemetry.ts` app adapter.
  `@gloups/observability` owns the runtime, native privacy plugin and
  artifact tools; keep Expo environment settings and journey call sites here.
  Keep URLs, bodies, credentials, account identifiers and health content out of
  events and labels. Follow the
  [package guidance](../../packages/observability/mobile/AGENTS.md) for shared
  implementation changes.
- Keep crash callbacks on JavaScript and both native platforms. They preserve
  diagnostic frames and symbol IDs while discarding arbitrary event context.
  Android cached-outbox attachments bypass event callbacks: do not add crash
  attachments, screenshots or replay. Revalidate pinned SDK behavior with
  synthetic release crashes and readable symbols before distributing an upgrade.
- Native projects and crash options are generated. Use a clean prebuild for a
  release, including when removing the crash DSN. Keep symbol artifacts private;
  EAS builds stage them without receiving production upload credentials.
- Configure direct screen analytics through `src/posthog.ts`, consuming
  `@gloups/observability/mobile/posthog`. Keep Expo settings and static Router
  segment mapping in the app; the package owns SDK behavior and privacy. Keep
  `MOBILE_EVENT` operation reporting on the existing API path. Follow the
  [package guidance](../../packages/observability/mobile/AGENTS.md) and
  [PostHog context](../../docs/posthog.md) when changing capture.

## Storybook

Import Expo UI's universal components through `@gloups/ui`'s public export;
preserve upstream props rather than adding custom component wrappers. Put
component stories in `.rnstorybook/stories/components/<function>` using direct
`<Function>/<Component>` titles, such as `Inputs/Button` and `Typography/Text`.
Follow the Grafana UI catalog structure: Docs Overview first, then Foundations
and functional categories. Components sort alphabetically; stories retain source
order, with an optional Overview followed by Examples, Basic, and focused states.
Use native documentation stories so guides also work on devices. Preview
appearance through each story's Host rather than injecting props into controls.
Keep the catalog behind `STORYBOOK_ENABLED=true` and out of normal app bundles.
Regenerate `storybook.requires.ts` through the existing tasks; it is ignored
output.

## Commands and verification

Run from the repository root:

| Task                               | Command                    |
| ---------------------------------- | -------------------------- |
| App development, Metro on 8085     | `bun run mobile:dev`       |
| App export                         | `bun run mobile:build`     |
| Native auth/session regressions    | `bun run test:mobile:unit` |
| Catalog development, Metro on 8086 | `bun run storybook:dev`    |
| Catalog exports                    | `bun run storybook:build`  |

Run `bun run typecheck` and `bun run check` for source/configuration changes.
Authentication changes also need the relevant native acceptance journeys;
native dependency changes need rebuilt apps. See the root
[setup](../../README.md#run-locally) and [verification](../../README.md#verify)
instructions. For UI/catalog work, follow the [mobile README](README.md),
including native accessibility and appearance review.
