# Universal UI

`@gloups/ui` is the Gloups entry point for Expo UI's universal API, shared
presentation components, and local theme tokens. It re-exports every component,
hook, and type from `@expo/ui` unchanged.

```tsx
import { Button, gloupsColors, Host } from "@gloups/ui";
import { useColorScheme } from "react-native";

const scheme = useColorScheme() ?? "light";

<Host colorScheme={scheme} matchContents seedColor={gloupsColors.metricBlue}>
  <Button label="Save changes" onPress={saveChanges} variant="filled" />
</Host>;
```

Expo selects SwiftUI on iOS, Jetpack Compose on Android, and its web
implementation for the browser. Gloups preserves upstream component identity,
props, defaults and behavior. Import presentation through the public package;
keep navigation, account state, authentication, networking and storage in the
application.

## Public API

The universal surface includes `Host`, `Button`, `Checkbox`, `Switch`, `Slider`,
`TextInput`, `Picker`, `BottomSheet`, `Collapsible`, `FieldGroup`, `List`,
`ListItem`, `Text`, `Icon`, `Row`, `Column`, `Spacer`, `ScrollView`, `RNHostView`
and `useNativeState`, together with their upstream types. The star export also
preserves additions in a future pinned Expo version without a second export
list. Native-only SwiftUI and Compose packages are outside this public surface.

Use the [SDK 58 universal reference](https://docs.expo.dev/versions/v58.0.0/sdk/ui/universal/)
for the upstream API.

### Screen presentation

- `GloupsScreenHeader` renders a scalable accessible heading with optional
  leading and trailing content. Today, Settings, and Account use it.
- `GloupsCard` provides the themed background and rounded corners for grouped
  content. Today, Settings, and Account set their own spacing and children.

Both components use React Native views outside Expo UI's `Host`. They follow
the device appearance by default and accept a `colorScheme` override for previews.

### Native tabs

`@gloups/ui/native-tabs` re-exports Expo Router's `NativeTabs` and trigger types
for consumers that supply the optional Expo Router peer. Keep `NativeTabs.Trigger`
elements directly inside `NativeTabs` in the consuming app's route layout. The
app provides the route names, labels, icons, and access rules. See the
[Expo Router native tabs guide](https://docs.expo.dev/router/advanced/native-tabs/).

## Host and appearance

Every native Expo UI subtree needs a `Host`. Flexbox styles belong on the Host;
inside, use universal `Row` and `Column`. Universal component styles translate
supported properties to native modifiers, rather than enabling unrestricted RN
layout. A React Native view inside the tree returns to RN layout: any Expo UI
children inside that view need a new Host. Use `RNHostView` to embed RN content
intentionally.

Use `matchContents` for intrinsic content such as a button. For a full-width
action, give the Host a bounded width and match its vertical content; set the
Button's width through its universal `style`. Scrollable content needs bounded
space rather than content matching on its scrolling axis.

`colorScheme` belongs to Host, not Button. Omit it to follow the device, or set
it for a preview. `seedColor` generates a Material palette on Android, applies
tint on iOS, and supplies web CSS colors. It does not guarantee that every
native color exactly matches a Gloups token. Tokens are data and are never
applied automatically by this package.

The catalog uses Metric Blue as its seed in both appearances. A pale dark-theme
accent can make a SwiftUI filled button's default white label unreadable; check
the generated foreground and background together rather than assuming the
semantic token pair will be carried over.

The iOS review also found weak contrast in the dark outlined variant with the
shared blue tint. Applying a shared seed alone does not guarantee native control
contrast; the web token tests do not certify it. Review each variant before
applying it to a production screen.

[Host reference](https://docs.expo.dev/versions/v58.0.0/sdk/ui/universal/host/).

When importing `Icon` through this facade, use a static XML asset import for
the Android value in `Icon.select`, such as `import star from "./star.xml"`
with a matching asset type declaration. Expo's Babel plugin recognizes imports
from `@expo/ui` itself; its dynamic XML import rewrite and platform asset
pruning do not apply to `@gloups/ui` imports. The catalog demonstrates the
runtime-compatible static form.

## Gloups theme

[`src/tokens.ts`](src/tokens.ts) remains the local source of truth. Its palette,
semantic themes, gradients, page backgrounds and card tokens are an exact port
of [GloupsApp/gloups design/colors.ts at c789221](https://github.com/GloupsApp/gloups/blob/c7892216d1f97a138d4f9b2249f987742489be74/design/colors.ts).
There is no runtime dependency on that repository.

- `gloupsColors` exposes the named brand colors.
- `gloupsThemes.light` and `.dark` expose semantic roles such as `accent`,
  `accentSurface`, `background`, `border`, `danger`, `ink`, `muted` and `surface`.
- `gloupsGradients`, `gloupsPageThemes`, `gloupsPageGradientColors` and
  `gloupsCardThemes` retain the Sunrise and card treatments.
- `GloupsColorScheme` and `GloupsTheme` type the appearances and semantic roles.
- `colors` is the compatibility palette for existing light product screens.

Use semantic roles for UI and named colors for intentional accents. Semantic
text pairs retain at least 4.5:1 contrast; a generated native palette needs its
own review. To sync upstream theme changes, use a fixed source revision,
update the provenance comment, run contrast checks and inspect both appearances
in Foundations / Colors.

## Migration from the custom components

Existing consumers use Expo UI's Button props. Use `GloupsScreenHeader` for
screen titles that share the Gloups layout.

| Previous API                 | Universal foundation                                                          |
| ---------------------------- | ----------------------------------------------------------------------------- |
| `variant="primary"`          | `variant="filled"` (the default)                                              |
| `variant="secondary"`        | `variant="outlined"`                                                          |
| `variant="tertiary"`         | `variant="text"`                                                              |
| A Button owned its Host      | The consumer supplies an explicit `Host`                                      |
| `colorScheme` on Button      | `colorScheme` on Host                                                         |
| `fullWidth`                  | Host sizing and the Button's universal `style`                                |
| `loading` and `loadingLabel` | Application-owned pending state, `disabled`, label and status                 |
| `tone="destructive"`         | No equivalent universal Button prop; not silently emulated                    |
| `Heading`                    | Application RN text with header semantics, or upstream Text where appropriate |
| `buttonThemes`               | Existing semantic `gloupsThemes` tokens                                       |

Existing account/authentication screens keep their pending labels and activation
guards in application code. The package no longer supplies an implicit spinner,
minimum target size or text wrapping policy. Review upstream control sizing,
large text, contrast, VoiceOver and TalkBack on each platform before release.

## Catalog and verification

The [mobile Storybook](../../apps/mobile/README.md) follows Grafana UI's
organization: documentation first, functional component groups, example
galleries and controllable basic stories. Stories consume this package's public
exports for Expo UI and Gloups presentation.

React, React Native, Expo and Expo UI are peers supplied by consumers. Web
consumers also supply the optional React DOM and React Native Web peers and
alias `react-native` to `react-native-web` in their bundler. The compiled ESM
and declaration exports serve default consumers; Metro consumes the native
source export. Build through the existing workspace task graph:

```sh
bun run --filter @gloups/ui build
bun run ui:test:web
bun run typecheck
bun run check
bun run storybook:build
```

The web check imports the compiled public package through the real RN Web
adapter. It checks upstream export identities, Host appearance, button/input
semantics and local token contrast. It does not establish native layout or
accessibility. Storybook's export checks iOS, Android and web bundling; native
interaction and screen-reader review remain separate.
