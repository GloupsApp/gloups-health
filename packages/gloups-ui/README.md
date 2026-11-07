# Universal UI

`@gloups/ui` re-exports Expo UI's universal components, hooks, and types.
Expo renders SwiftUI on iOS, Compose on Android, and a web implementation
in the browser. See the [Expo UI reference](https://docs.expo.dev/versions/v58.0.0/sdk/ui/universal/).

```tsx
import { Button, gloupsColors, Host } from "@gloups/ui";
import { useColorScheme } from "react-native";

const scheme = useColorScheme() ?? "light";

<Host colorScheme={scheme} matchContents seedColor={gloupsColors.metricBlue}>
  <Button label="Save changes" onPress={saveChanges} variant="filled" />
</Host>;
```

`GloupsScreenHeader` provides an accessible heading with optional leading
and trailing content. `GloupsCard` provides a themed background and rounded
corners. Both use React Native views and can sit outside `Host`.
`@gloups/ui/native-tabs` exposes Expo Router's `NativeTabs`. Put triggers
directly inside `NativeTabs` in the app's route layout. See the
[Expo Router native tabs guide](https://docs.expo.dev/router/advanced/native-tabs/).

## Layout and appearance

Put a `Host` at each native Expo UI boundary. Use React Native layout styles
on the Host and use universal `Row` and `Column` inside it. Use `RNHostView`
to embed React Native content. Any Expo UI subtree inside the embedded
React Native layout needs its own Host.

Use `matchContents` for intrinsic controls. For a full-width action, bound
the Host width, match its vertical content, and set the Button width
with its universal `style`. Bound scrollable content along its scroll axis.
See the [Host reference](https://docs.expo.dev/versions/v58.0.0/sdk/ui/universal/host/).

Set `colorScheme` on Host for previews. Omit it to follow the device.
`seedColor` generates a palette on Android, sets a tint on iOS, and
supplies web colors. Inspect each native variant in light and dark mode.
In previous iOS review, a pale seed made the filled Button label hard to
read, and the dark outlined Button had weak contrast with the shared tint.

Use a static XML import for the Android value in `Icon.select`. Expo's
dynamic XML import rewrite and asset pruning target direct `@expo/ui`
imports. A static import works through `@gloups/ui`.

## Gloups theme

[`src/tokens.ts`](src/tokens.ts) ports the original palette and semantic
themes from a fixed revision of the
[Gloups design file](https://github.com/GloupsApp/gloups/blob/c7892216d1f97a138d4f9b2249f987742489be74/design/colors.ts).

| Export                                                                                | Use                                                      |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `gloupsColors`                                                                        | Named brand colors such as Metric Blue                   |
| `gloupsThemes.light`, `gloupsThemes.dark`                                             | Semantic roles such as `background`, `ink`, and `danger` |
| `gloupsGradients`, `gloupsPageThemes`, `gloupsPageGradientColors`, `gloupsCardThemes` | Sunrise backgrounds and cards                            |
| `colors`                                                                              | Compatibility palette for existing light screens         |

Use semantic roles for interface colors and brand colors for accents.
Maintain 4.5:1 contrast for normal text. For a theme sync, update source
provenance, run the web contrast checks, and inspect both appearances.

## Migrate older controls

Use the upstream Button variants `filled`, `outlined`, and `text` in place
of `primary`, `secondary`, and `tertiary`. Supply the Host and its appearance
explicitly. Move loading labels, `disabled`, repeat-tap guards, and accessible
status into the app. For a shared screen title, use `GloupsScreenHeader`.

## Design references

The health coach mockups of November 2026 drew on a Mobbin export of 2,064 iOS
screens from four apps: recovery coaching, wearable recovery, nutrition
tracking, and general health with a coach. The export stays out of Git. New
screens follow these patterns from that review:

- Show missing data as a grey `--` with the reason and how to get it, never as 0. A baseline still being learned says how many nights remain.
- Give each trend its value, a one-word status, a small chart with the personal
  range, a period selector, the average, the change from the previous period,
  one sentence of explanation, and the data source.
- Break a score into factors, each a bar against its personal range.
- Confirm a saved entry with a toast that offers undo. Ask follow-up questions
  only after an answer that calls for them.
- Collect several foods in a basket that stays open and saves once. Run photo
  analysis in the background, then let the user check each item.
- During a workout, keep one full-width main action, show the next step and
  last time's result, and put pause and abandon in a sheet.
- Make every coach proposal cite the facts it used, show before and after, and
  wait for an explicit accept. An applied action can be undone.
- Show the last sync time and move from catching up to up to date.

Leave out streaks, badges, leaderboards, opaque scores, sales on the Today
screen, goals changed without acceptance, and training advice by cycle phase.

## Build and verify

Install the package as a `workspace:*` dependency. Consumers supply the
platform peers. Web consumers use React DOM, React Native Web, and the
bundler alias from `react-native` to `react-native-web`. Metro uses the
native source export. Other consumers use compiled ESM and declarations.

```sh
bun run --filter @gloups/ui build
bun run ui:test:web
```

The web tests exercise the compiled export through React Native Web,
including component identity, Host appearance, semantics, and token
contrast. Review native layout and interaction on devices or simulators.
