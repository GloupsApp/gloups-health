# Mobile UI and Storybook

The app uses Expo SDK 58 and Expo Router. `src/app` owns routes; account and
authentication logic lives outside the route directory. The existing
`gloups-health://verified` and `gloups-health://reset-password?token=…` email
callbacks resolve through Router on launch and while the app is open.

The iOS bundle identifier and Android package are `app.gloups.health`. Builds
reuse the existing `gloups/gloups` EAS project
(`3cbdf5b7-46f6-4c69-986f-954881b80635`) and its remote signing/version state.

## Operational telemetry and crash reporting

The reusable implementation lives in
[`@gloups/mobile-observability`](../../packages/mobile-observability/README.md).
The app supplies Expo/build configuration through small runtime adapters and the
package's Expo plugin. Account journey call sites remain next to app behavior.

Release builds send first-party operational events to
`EXPO_PUBLIC_API_URL/api/telemetry/mobile`. Events contain allowlisted operation,
outcome, platform, release, timestamp, duration and optional API request ID. The
queue holds at most 100 events in memory, sends 20 per batch, expires events after
one hour and drops a batch after five failed attempts. Delivery uses no account
cookie, and telemetry failures cannot change account operations. Queue loss is
reported separately when delivery recovers. Process termination loses unsent
operational events; these counts are supporting client evidence, not a complete
record of server actions.

The startup measurement begins when the JavaScript telemetry module loads and
ends at the first React frame. Foreground event-loop delay measures slow
JavaScript turns. These measurements do not represent native process startup or
full screen rendering. Authentication acceptance and account-ready outcomes are
separate events. Local credential clearing and remote sign-out confirmation are
also separate outcomes. Background cancellation and retired responses are not
counted as application failures.

Set `EXPO_PUBLIC_RELEASE` to the immutable release/build identifier when building
an app. Set `EXPO_PUBLIC_TELEMETRY_ENABLED=false` to disable operational events.
Development builds do not send operational telemetry.

Direct screen analytics consumes `@gloups/mobile-observability/posthog` through
the thin [`src/posthog.ts`](src/posthog.ts) adapter. The package's `posthog/`
folder owns the pinned SDK, configuration validation, filtering and delivery;
the app owns Expo configuration and static Router segment mapping. Configure
`EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN` and `EXPO_PUBLIC_POSTHOG_HOST` in the ignored
local environment or EAS production environment before building. The SDK emits
only fixed screen labels with a fresh event UUID identity; it captures no screen
content, account identity, session/device identifiers, replay, flags, push or
errors. Its bounded queue stays in memory, and development builds do not send
screen events. Operational reports still use the API, so SDK screen counts and
account-operation outcomes have separate capture sources. See the
[PostHog runbook](../../docs/posthog.md#direct-react-native-screen-analytics).
The SDK's Expo peer modules require rebuilt native apps; no optional PostHog
native plugin is installed.

Native crash reporting uses the pinned Sentry SDK with the self-hosted GlitchTip
service. Set `EXPO_PUBLIC_CRASH_DSN` to the public-key HTTPS DSN for the mobile
project before prebuilding and compiling the native app. The DSN is a public
ingestion address. Cloud builds and developer machines receive no private upload
token. The operator helper reads the protected token only inside the telemetry
VM; never give it an `EXPO_PUBLIC_` name or put it in Expo configuration. Set
`SENTRY_ORG` and `SENTRY_PROJECT` to the self-hosted project. `SENTRY_URL` is
required when configuring the DSN and points to the private artifact service,
for example the CLI-tested `http://localhost:3180/` through the private operator
gateway. This is build configuration; the app sends events through the public DSN.
The public DSN
uses `https://<public-key>@api.gloups.app/api/telemetry/crashes/<project-id>`;
the public ingress accepts crash events while artifact/admin APIs remain private.

The native callbacks start before React and rebuild events from exception type,
stack frames, binary/debug identifiers and release information. They discard
messages, exception values, users, requests, arbitrary contexts, register values,
breadcrumbs, thread names, local variables and attachments. Memory introspection,
screenshots, view hierarchies, session replay, automatic session tracking and logs
are disabled. The JavaScript callback follows the same policy and retains Metro
debug IDs. No screen text, credential-bearing URL or health payload belongs in a
crash report. Native crash files are cached by the SDK and retried after restart;
this is independent of the in-memory operational event queue. Native crash
reporting needs a rebuilt app and is unavailable in Expo Go.

The Metro configuration adds debug IDs and `mobile:build` exports source maps.
EAS builds use `SENTRY_DISABLE_AUTO_UPLOAD=true`;
they receive no production upload token or SSH key. The iOS Hermes composition
hook preserves Metro debug IDs in the composed map. The success hook stages the
maps, bundle and native symbols in `observability-artifacts/<platform>/`, and
the EAS profile retains that directory as a private build artifact.

On a clean checkout, the EAS post-install hook compiles
`@gloups/mobile-observability` (including its contracts dependency and generated
SDK runtime) and `@gloups/ui` before Metro bundles the app. Their runtime exports
point at ignored `dist` directories, so installing dependencies alone is
insufficient. Expo runs this hook after prebuild and, on iOS, after pod
installation. The observability plugin and release helper expose source so
prebuild can load them before compilation. Contract sources are already
committed; normal app builds do not need the ignored Storybook index.

Download and extract that artifact archive. Validate it locally, then use the
SSH/Lima operator helper from the repository root:

```sh
bash tools/upload-mobile-observability.sh --check /absolute/path/to/observability-artifacts/ios
bash tools/upload-mobile-observability.sh /absolute/path/to/observability-artifacts/ios
bash tools/upload-mobile-observability.sh /absolute/path/to/observability-artifacts/android
```

For local canaries, wait for the build and staging hook to finish, then copy the
complete platform directory into a release-specific immutable directory before
starting another build. Give the uploader that snapshot path. The repository's
`observability-artifacts/<platform>` directory is scratch space that the next
build overwrites; never upload it while a build is running.

The helper transfers approved artifacts to a private VM job and runs the
validated uploader there with server-only credentials. It validates the release
manifest and map debug IDs, uploads symbols and compares R8 UUID metadata when
obfuscation is enabled. It succeeds only after the expected native identifiers
and exact R8 mapping appear in the private service's API. Native/source context
uploads are disabled. Keep artifacts with the matching release archive; never
publish the symbol directory with the app. A release is observable only
after a synthetic JavaScript error and native crash are ingested and resolve to
readable frames on each platform. Verify that the stored event has no synthetic
email, cookie, OAuth state or reset token. Generated native projects and
`sentry.options.json` remain ignored output.

The pinned Android NDK SDK uses an in-process JSON crash backend with automatic
attachments disabled. Its cached-outbox transport can bypass event callbacks
for explicitly added raw attachments. Keep those features disabled and repeat
the native canary after SDK changes. Remove a crash DSN with a clean native
prebuild so a previous generated configuration cannot survive into a release.
See the [observability runbook](../../docs/observability.md) for investigation,
production evidence and remaining limitations.

The [Faro SDK evaluation](../../docs/observability.md#faro-react-native-evaluation-november-1-2026)
compares replacing this implementation with the published Grafana React Native
SDK, including the remaining privacy, delivery, backend and release-build work.

## Start Storybook

From the repository root, after `bun install --frozen-lockfile`:

```sh
bun run storybook:ios
bun run storybook:android
bun run storybook:web
```

Use one command at a time, or `bun run storybook:dev` to start Metro and choose
a device. Metro uses port **8086**, separate from the app on **8085**. The browser
preview is at `http://localhost:8086`. React Native Storybook also serves its
story index on **7007**. No API configuration, sign-in, or running backend is
needed for the component catalog.

For an Android emulator, `bun run storybook:android -- --localhost` uses the
local Metro connection through ADB port forwarding instead of LAN discovery.

Use a matching SDK 58 Expo Go client or rebuild your native development client
after installing the new native dependencies. Rebuild with
`bun expo run:ios` / `bun expo run:android` from this directory. The browser
shows the web renderer; review native sizing, gestures, Dynamic Type, VoiceOver,
and TalkBack on the actual platforms before releasing a component.

`metro.config.cjs` uses Storybook's recommended entry-point swapping. Its
wrapper replaces `expo-router/entry` with `.rnstorybook/index.tsx` only when
`STORYBOOK_ENABLED=true`. Normal builds keep Router and exclude the stories,
addons, and Storybook UI. The app has no Storybook route. Web is enabled only
for the catalog; the application still targets iOS and Android.

## Button catalog

The catalog follows [Storybook's organization guidance](https://storybook.js.org/blog/structuring-your-storybook/):
introduce the library first, document foundations, group components by function,
then demonstrate realistic compositions. Sidebar order is explicit in
`.rnstorybook/preview.tsx`; the initial page is Welcome / Introduction.

```text
Welcome
  Introduction
  Getting started
  Contributing
  Changelog
Foundations
  Colors
    Brand palette
    Light theme
    Dark theme
    Sunrise
Components
  Buttons
    Button
      Overview
      Playground
      Primary / Secondary / Tertiary
      Destructive / Disabled / Loading
      Content width / Long label / Themes
Recipes
  Saving changes
    Save changes
```

Welcome and Overview are native documentation stories, using React Native text
and views so the same guides work on devices and in the browser. They cover
installation, usage, accessibility, contribution, and unreleased changes.
Documentation and foundation pages hide irrelevant Controls and Actions panels.

Playground exposes the label, emphasis, tone, width, disabled state, and loading
state. Presses appear in Actions. Feature stories isolate states and edge cases.
Themes compares both appearances together. Long label constrains width to
expose wrapping issues. Recipes / Saving changes simulates a save, blocks repeat
presses while pending, and announces the completed save count.

The component itself belongs to `@gloups/ui`; stories import its public export.
Add component stories under `.rnstorybook/stories/components/<function>` with
`Components/<Function>/<Component>` titles. Keep Overview and Playground first,
then feature stories. Put compositions in Recipes. Avoid empty categories or
placeholder components before their API and native behavior are ready to review.

## Original Gloups theme

The shared [theme tokens](../../packages/ui/README.md#gloups-theme) reuse the
exact brand and semantic colors from [GloupsApp/gloups `design/colors.ts`](https://github.com/GloupsApp/gloups/blob/c7892216d1f97a138d4f9b2249f987742489be74/design/colors.ts).
The catalog uses the original Sunrise canvas, solid card colors, Charcoal
actions, and Metric Blue accents. Foundations / Colors shows names, values,
source provenance, and both light and dark semantic roles.

System, Light, and Dark controls appear above every story. They update
Storybook globals, the canvas, documentation, and native button appearance
together. System follows the device setting; the catalog does not change the
device's appearance preference. Storybook's own navigation uses the Gloups brand
name and Metric Blue selection accent.

## Verification

```sh
bun run typecheck
bun run check
bun run ui:test:web
bun run test:mobile:unit
bun run mobile:build
bun run storybook:build
```

The app build requires `EXPO_PUBLIC_API_URL` as usual. Storybook's build does
not. Its export contains iOS, Android, and web bundles under
`apps/mobile/dist-storybook`; the directory and generated `storybook.requires.ts`
are ignored. CI validates both app and catalog exports. Vite Task orders shared
package builds and typechecks before the Storybook export and caches its output.
The Metro server and Bun tests run uncached. `storybook:generate` runs before
typechecking a fresh checkout, and the generated story index is retained in the
typecheck task's cached outputs.

The native app, Bun auth tests, and Storybook have separate TypeScript projects
so browser/test declarations do not leak into the native fetch environment.

Setup references: [React Native Storybook](https://storybookjs.github.io/react-native/docs/intro/getting-started/),
[Vite+ workspace tasks](https://viteplus.dev/guide/run),
[Expo UI](https://docs.expo.dev/versions/v58.0.0/sdk/ui/), and
[Expo Router installation](https://docs.expo.dev/router/installation/).
