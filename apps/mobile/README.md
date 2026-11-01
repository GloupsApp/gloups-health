# Mobile UI and Storybook

The app uses Expo SDK 58 and Expo Router. `src/app` owns routes; account and
authentication logic lives outside the route directory. The existing
`gloups-health://verified` and `gloups-health://reset-password?token=…` email
callbacks resolve through Router on launch and while the app is open.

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
