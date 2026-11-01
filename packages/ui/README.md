# Universal UI

`@gloups/ui` contains presentation primitives shared by Expo and React Native Web. It exports `Button`, `ButtonProps`, `buttonThemes`, `Heading`, `HeadingProps`, and the Gloups color and theme tokens. The account and authentication screens consume these primitives.

```tsx
import { colors, Heading } from "@gloups/ui";

<Heading>Your account</Heading>;
```

The package owns no account state, authentication, navigation, network calls, or storage. Keep business features in their owning application. React and React Native are peer dependencies, provided by the consuming app, so the library does not bundle another React runtime.

## Gloups theme

[`src/tokens.ts`](src/tokens.ts) is the local source of truth. Its brand palette,
semantic themes, gradients, page backgrounds, and card tokens are an exact port
of [GloupsApp/gloups `design/colors.ts` at c789221](https://github.com/GloupsApp/gloups/blob/c7892216d1f97a138d4f9b2249f987742489be74/design/colors.ts).
The package has no runtime dependency on the original repository.

- `gloupsColors` exposes the 12 named brand colors, including Metric Blue,
  Hero Sky, Paper Warm, Charcoal, Signal Gold, Recovery Green, Sleep Lilac,
  and Coral Signal.
- `gloupsThemes.light` and `.dark` provide semantic roles: `accent`,
  `accentSurface`, `background`, `border`, `danger`, `ink`, `muted`, `surface`,
  and the existing nutrition accents.
- `gloupsGradients`, `gloupsPageThemes`, and `gloupsCardThemes` preserve the
  Sunrise canvas and solid card treatments. `gloupsPageGradientColors` exposes
  the same color stops for native gradient views. The catalog renders them
  through Expo LinearGradient on every platform.
- `GloupsColorScheme` and `GloupsTheme` type the supported appearances and roles.
  The existing `colors` export remains a light-theme compatibility alias; its
  interactive field outline uses `muted` to remain visible on light surfaces.

```tsx
import { gloupsThemes } from "@gloups/ui";
import { useColorScheme } from "react-native";

const scheme = useColorScheme() ?? "light";
const theme = gloupsThemes[scheme];
// Use theme.ink for text and theme.surface for a supporting surface.
```

Use semantic roles for interface styling and named brand colors for intentional
accents. Bright signal colors are documented as swatches; they are not defaults
for body text. Buttons derive their primary fill from `accent`, destructive
color from `danger`, and disabled fill from `accentSurface`. Their visible web
outline uses the existing `muted` token so it stays distinct from its surface.
Foregrounds retain at least 4.5:1 contrast in both appearances.

To sync a future upstream theme change, inspect the original source at a fixed
commit, update the local values together, update the source revision comment,
run the contrast checks, and inspect Foundations / Colors and the native Button
stories. Do not edit a separate button palette to compensate for a token change.

## Button

```tsx
import { Button } from "@gloups/ui";

<Button
  label="Save changes"
  onPress={saveChanges}
  loading={isSaving}
  loadingLabel="Saving changes…"
/>;
```

`variant` selects `primary` (the default), `secondary`, or `tertiary` emphasis.
Use one primary action per group. `tone="destructive"` identifies an irreversible
action; the caller owns any confirmation. `fullWidth` defaults to `true`; set it
to `false` for content-sized actions. Labels wrap instead of being truncated.
`colorScheme` optionally forces `light` or `dark`; otherwise the device controls
appearance. The original Gloups themes use Charcoal for primary actions in light
appearance and a pale foreground accent in dark appearance.

`loading` and `disabled` block activation at the native control and in the press
handler. Pending actions show an inline progress indicator and an accessible
loading label. The caller owns asynchronous work and must clear `loading` on
success or failure. There is no internal timer or network behavior.

Metro selects `button.ios.tsx` (Expo UI SwiftUI buttons, including the destructive
role) or `button.android.tsx` (Expo UI Material 3 filled, outlined, and text
buttons). Each owns its native `Host`, so consumers can place it directly in a
React Native layout. System fonts scale with user settings; controls have at
least a 48-point/dp touch target and grow with content. Native press feedback
comes from the platform control. Install compatible `expo` and `@expo/ui` peers
in native consumers. They are optional for web-only consumers.

The default `button.tsx` renders a semantic button through React Native Web,
including disabled and busy states. It imports no native Expo UI modules.
The compiled-package web checks verify accessible headings, button names,
disabled controls, and loading announcements through the actual web adapter.

The [mobile Storybook](../../apps/mobile/README.md) groups the public API under
Components / Buttons / Button: Overview documents usage, Playground exposes
controls, and feature stories isolate variants and edge cases. Foundations /
Colors documents the source palette and both semantic themes. Recipes / Saving
changes shows a complete pending-to-success interaction.

`Heading` declares its client boundary for React Server Component consumers. The colour tokens remain plain data in their own module.

`bun run --filter @gloups/ui build` runs the package's Vite Task build, emitting ESM and declarations under `dist`; `tsc-alias` supplies extensions for emitted relative imports. The `types` and default exports use those artifacts. The `react-native` export points Metro at source for development updates. The Vite Task dependency graph builds the package before its consumers, including when invoked with the mobile filter. Modern Expo discovers workspace packages automatically; no legacy Metro watch-folder override is required.

Web consumers install compatible React, React DOM, and React Native Web versions and alias `react-native` to `react-native-web` in their bundler. React Native Web is an optional peer; it is installed for the package's web check alongside React DOM. This is the universal-component pattern from the [Turborepo React Native Web example](https://github.com/vercel/turborepo/tree/main/examples/with-react-native-web). The `apps/web` directory currently has no application; the shared package does not create a new web product.

`bun run ui:test:web` builds the package through Vite Task and renders its compiled export through the real React Native Web adapter. The build can reuse cached output; the Bun test itself runs uncached. The check verifies the heading role, text, and forwarded test identifier. CI runs it alongside the API and mobile checks.

The web check is TypeScript. The package typecheck verifies production source separately from its test project, including the web check. The root `tsconfig.vite.json` checks workspace task configuration and the shared helper. Test-only source resolution allows checking a fresh checkout before build artifacts exist; the runtime check still imports the compiled package export.

Use the React Native library compiler preset and the React/React Native lint profiles. Keep platform APIs out of shared primitives; introduce platform-specific files when a real component needs them.
