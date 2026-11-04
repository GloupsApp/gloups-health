# Mobile development

The Expo app runs on iOS and Android. Expo Router owns routes in
[`src/app`](src/app). The signed-in app has Today and Settings tabs and an
Account screen.

## Run the app

1. Install dependencies and start the API using the
   [local setup](../../README.md#run-locally).
2. Check `EXPO_PUBLIC_API_URL` in `packages/gloups-mobile/.env.local`. A physical phone
   needs a reachable API address. On the Android emulator, use
   `http://10.0.2.2:4345` or forward port 4345 with `adb reverse`.
3. From the root, run `bun run mobile:dev` for Metro on port 8085. From
   `packages/gloups-mobile`, install the matching native debug build.

   ```sh
   RCT_METRO_PORT=8085 bun expo run:ios --port 8085
   bun expo run:android --port 8085
   ```

   Run the command for your platform. These builds reuse the running Metro
   server. For an iOS install before starting Metro, use
   `RCT_METRO_PORT=8085 bun expo run:ios --no-bundler`.

Native configuration comes from `app.json`, `app.config.ts`, and the
config plugins. Rebuild the debug app after native changes. Use a native
debug build for auth acceptance. The provider flow needs the
[HTTPS test API setup](../../docs/api-operations.md#apple-google-and-linked-methods-glo-6).

## Try the fictional Companion

Open `gloups-health://companion-example` in the native development build, or
choose **Explore** in Settings. The example uses synthetic records and needs
neither sign-in nor health storage permission. Choose one of six fictional
days and use the follow-up buttons to inspect an observation or suggestion.

## Try Apple Health with synthetic data

Use a dedicated iOS test device or simulator that contains only synthetic
Apple Health records. Enable `LOCAL_APPLE_HEALTH_IMPORTS=true` on the local
API and set `GLOUPS_ENABLE_APPLE_HEALTH=true` when generating the iOS
project so the build requests the HealthKit entitlement. Production APIs
ignore the import setting. Use a synthetic Gloups account, allow health record storage
in Settings, and choose **Connect Apple Health** in Today.

Add a known sleep interval within the previous seven days. The Sleep card
shows the night, its Apple Health source, and when Gloups imported the
records. Gloups counts in-bed and asleep intervals separately. If more than one
source covers the same night, Gloups uses the one with the most recorded
sleep and does not add time from other sources. Missing measurements remain
unavailable. Try the import again to verify that the totals do not change,
and check that another synthetic Gloups account starts with no records.

Choose **Import movement** on Today to load steps, active energy, and
exercise time for the selected day. Gloups uses watch measurements when
they overlap phone measurements and adds phone measurements only for
time the watch did not cover. An interval that crosses a source or day
boundary contributes in proportion to the covered time. An empty import
does not imply zero activity.

Choose **Import workouts** and open a row to see its source, duration,
distance, and energy when recorded. Workouts belong to the day they
started in the selected timezone. Their values do not add to the
movement totals.

Open **Settings → Apple Health** to check the connection, retry an import,
pause while keeping records, or remove the Gloups copy. Reopen Today to
resume an interrupted import from the last committed position. Removing
imported data stops the connection and preserves manual check-ins. A later
connection requires a deliberate action.

An empty read can mean that Apple Health has no records or that they are
unavailable to Gloups. Android shows that Apple Health is unavailable; manual
check-ins still work.

## Run native acceptance tests

Start the API, test inbox, and Metro, then install the debug build. The
native suite expects an inbox that returns captured messages from
`http://127.0.0.1:4346/messages` with the API's bearer token. Set fresh
synthetic credentials before each run.

```sh
export E2E_USER_ADULT_USERNAME="glo5-$(openssl rand -hex 6)@example.test"
export E2E_USER_ADULT_PASSWORD="$(openssl rand -hex 12)"
bun run test:mobile:ios
```

Use `bun run test:mobile:android` for Android.

The default targets are `Gloups GLO-5 iPhone` and `emulator-5560`.
Set `GLO5_IOS_DEVICE` or `GLO5_ANDROID_DEVICE` to choose another device.
If Android needs ADB forwarding, target the selected device. For the
default emulator, use:

```sh
adb -s emulator-5560 reverse tcp:8081 tcp:8085
adb -s emulator-5560 reverse tcp:4345 tcp:4345
```

The runner uses synthetic credentials and the iOS journey expects the
simulator's default Password AutoFill prompts. Reports are in ignored
`packages/gloups-e2e/mobile/.e2e/`. See the [acceptance guide](../gloups-e2e/AGENTS.md).

## Start Storybook

Run one command at a time from the repository root.

```sh
bun run storybook:ios
bun run storybook:android
bun run storybook:web
```

Use `bun run storybook:dev` to start Metro and choose a device. The catalog
uses port 8086 and serves its index on port 7007. The browser preview is
`http://localhost:8086`. The catalog runs without the API or a sign-in.
For Android over ADB, run `bun run storybook:android -- --localhost`.

Use a matching Expo Go client for supported catalog components or rebuild
your native development app. The Metro config swaps the entry point when
`STORYBOOK_ENABLED=true`. Regular app bundles use Expo Router.

## Add a story

Use the [public UI exports](../gloups-ui/README.md) and put component
stories in `.rnstorybook/stories/components/<function>`. Name the story group
`<Function>/<Component>`, for example `Inputs/Button`. The catalog opens
with Docs Overview, then lists Foundations, functional groups, and Recipes.
Components sort alphabetically and stories within each component follow
source order. See [catalog ordering](.rnstorybook/preview.tsx).

Use Examples for common configurations and Basic for interactive Controls.
Keep controlled values synchronized with Controls and forward callbacks to
Actions. Add an Overview if a component needs instructions and focused
stories for states worth reviewing. Use React Native views and text in
documentation stories so they work on devices and web.

Use an explicit `Host` for each native Expo UI subtree. System, Light, and
Dark update the catalog and native Host appearance. Keep per-control props
and application-owned pending behavior in the story itself. See
[React Native Storybook](https://storybookjs.github.io/react-native/docs/intro/getting-started/).

## Verify and release

| What you changed             | Command                                          |
| ---------------------------- | ------------------------------------------------ |
| App logic or SDK integration | `bun run test:mobile:unit`                       |
| App bundle or configuration  | `bun run mobile:build`                           |
| Catalog or UI exports        | `bun run storybook:build`, `bun run ui:test:web` |

The app export requires `EXPO_PUBLIC_API_URL`. The catalog export produces
iOS, Android, and web bundles in `packages/gloups-mobile/dist-storybook/`. Workspace
tasks generate the ignored Storybook index before typechecking. Review
layout, touch targets, large text, VoiceOver, and TalkBack on the actual
platforms.

The app uses `app.gloups.health` and the existing `gloups/gloups` EAS project.
See the [release and crash artifact steps](../../docs/observability.md#mobile-distribution-and-release-artifacts)
and [screen analytics configuration](../../docs/posthog.md#direct-react-native-screen-analytics).
