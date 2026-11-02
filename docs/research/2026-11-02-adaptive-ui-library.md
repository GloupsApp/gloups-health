# Adaptive UI library for Gloups

Research date: 2 November 2026. Recommendation for the existing Expo SDK 58
iOS/Android application. This is a library selection and architecture study;
it does not change runtime code or claim that native behavior was tested.

Implementation decision after this study: Gloups chose to mirror Expo universal
directly, without retaining custom Button/Heading wrappers or adding components.
The [package guide](../../packages/ui/README.md) describes that foundation and
its migration; the alternatives and tradeoffs below remain the research record.

**Recommendation.** Build on `@gloups/ui`, backed by Expo UI. Prefer Expo's
universal components for new controls when they satisfy the component contract.
Keep small platform adapters for capabilities that need SwiftUI or Compose APIs.
Keep Gloups tokens, accessibility policy and component behavior in the shared
package. The existing Button already follows this architecture and has useful
reasons to retain its adapters.

The deciding requirement is that one application API renders an appropriate
control on each OS. Expo's universal layer delegates to SwiftUI on iOS and
Jetpack Compose on Android. Its web implementation uses React DOM or React
Native Web. That directly supports the requested platform adaptation.
[Expo universal API](https://docs.expo.dev/versions/v58.0.0/sdk/ui/universal/).

**Selection criteria.** I evaluated native appearance and behavior first, then
Gloups branding, shared APIs, accessibility control, integration cost and
maintenance. Web is a catalog requirement in this repository, rather than a
second product driving the choice. Recommendations below are architectural
judgments based on official documentation and source, not performance rankings.
No comparable runtime benchmark was performed.

**The current shortlist.** These options solve different problems. A toolkit
built from React Native primitives can be an excellent design-system foundation;
automatic SwiftUI/Compose rendering is a separate capability.

| Option                            | Rendering and platform adaptation                                                                                   | Customization and cost for Gloups                                                                           | Assessment                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Expo UI**                       | Universal components delegate to SwiftUI and Compose; native APIs remain available.                                 | Shared props plus native modifiers; exact native customization sometimes needs adapters. Already installed. | **Best fit for the stated requirement.**                                                   |
| **NativeWindUI**                  | Intentionally different iOS/Android designs. Its Button uses RN `Pressable`, platform selection and Android ripple. | Copied source with NativeWind styling; commercial Pro content has team-seat and redistribution terms.       | Closest alternative if platform-specific RN designs and editable source become preferable. |
| **Tamagui**                       | Shared RN/web components; `Adapt` changes presentations by platform or breakpoint.                                  | Typed tokens, themes, composable primitives and optional compiler; adds a styling framework.                | Best alternative if a substantial shared web/mobile design system becomes the priority.    |
| **React Native Paper**            | Material Design components on both OS, with platform adjustments.                                                   | Mature themes and broad component coverage; Apple-native appearance needs additional implementation.        | Strong choice when Material is the intended visual language on both platforms.             |
| **React Native Reusables**        | RN components and RN Primitives, with a shadcn-style starting design.                                               | Copied source using NativeWind or Uniwind; team owns customization and updates.                             | Good source of custom components if Gloups needs a broader RN catalog.                     |
| **gluestack UI**                  | RN components; Button is based on `Pressable`.                                                                      | Copy-in source, NativeWind v5/Tailwind v4 and Expo Router integration.                                      | Good Tailwind-oriented component foundation; platform visual policy remains ours.          |
| **HeroUI Native**                 | Composable RN controls with configurable animated feedback.                                                         | Tailwind v4 through Uniwind, component slots and themes.                                                    | Modern branded-UI contender; adds little toward automatic native toolkit selection.        |
| **RNEUI / React Native Elements** | General RN toolkit; some controls offer explicit iOS/Android variants.                                              | Theme system and broad catalog; adaptation varies by component.                                             | Useful general toolkit, with less benefit than Expo UI for this requirement.               |

Evidence for the table: Expo's
[overview](https://docs.expo.dev/versions/v58.0.0/sdk/ui/), NativeWindUI's
[introduction](https://nativewindui.com/introduction),
[Button source](https://nativewindui.com/component/button) and
[terms](https://nativewindui.com/terms), Tamagui's
[introduction](https://tamagui.dev/docs/intro/introduction) and
[Adapt](https://tamagui.dev/ui/adapt), Paper's
[repository](https://github.com/callstack/react-native-paper), Reusables'
[repository](https://github.com/founded-labs/react-native-reusables), gluestack's
[Button](https://gluestack.io/ui/docs/components/button), HeroUI's
[introduction](https://heroui.com/en/docs/native/getting-started) and
[Button](https://heroui.com/en/docs/native/components/button), and RNEUI's
[overview](https://reactnativeelements.com/docs) and
[SearchBar](https://reactnativeelements.com/docs/components/searchbar).

NativeWindUI deserves particular attention because it explicitly provides
platform-specific experiences. Its copied Button offers direct styling freedom
in normal RN layout. Expo UI better matches Gloups' preference for the actual
native toolkit controls and avoids another styling setup. If using paid source,
review the applicable developer seats and reuse terms for the internal package;
do not assume a commercial component purchase grants redistribution rights.

**Popularity and maintenance.** Rounded GitHub counts observed during this
research were about 25.9k stars for
[RNEUI](https://github.com/react-native-elements/react-native-elements), 14.5k for
[Paper](https://github.com/callstack/react-native-paper), 14.3k for
[Tamagui](https://github.com/tamagui/tamagui), 8.7k for
[Reusables](https://github.com/founded-labs/react-native-reusables), 5.3k for
[gluestack](https://github.com/gluestack/gluestack-ui), and 3.7k for
[HeroUI Native](https://github.com/heroui-inc/heroui-native). These are imperfect,
crawl-dependent indicators of attention, not production usage. Expo's monorepo
star count would not be a comparable measure of Expo UI adoption.

Current release evidence matters more than old comparison articles:

- Expo UI's native APIs became stable in SDK 56. SDK 58 was released on
  15 October 2026, and the current SDK 58 UI pages recommend `~58.0.26`.
  [SDK 56](https://expo.dev/changelog/sdk-56),
  [SDK 58](https://expo.dev/changelog/sdk-58).
- Tamagui's observed release was 3.0.18 on 16 October. Its platform adaptation
  includes moving Select, Dialog and Popover contents into another container;
  it does not imply that every component becomes a SwiftUI/Compose widget.
  [Releases](https://github.com/tamagui/tamagui/releases).
- Paper's stable release was 5.15.3; 6.0.0-alpha.1 was released on 29 October.
  Treat the alpha as a separate adoption decision.
  [Paper releases](https://github.com/callstack/react-native-paper/releases).
- gluestack v5 became stable on 25 June. Its announcement explicitly drops
  Next.js support and universal monorepo adapters while focusing on Expo/RN.
  Older descriptions of its web strategy can therefore mislead.
  [v5 announcement](https://gluestack.io/blogs/gluestack-ui-v5-stable-release).
- RNEUI 5.0.0 is stable, following a long release gap and a renewed small
  maintainer team. HeroUI Native's observed release was 1.0.11 on 20 October.
  [RNEUI releases](https://github.com/react-native-elements/react-native-elements/releases),
  [HeroUI releases](https://github.com/heroui-inc/heroui-native/releases).

These observations do not establish that each alternative works with Gloups'
exact Expo 58/RN 0.88 dependency set. No alternative was installed or built.

**Other relevant options.** UI Kitten remains a viable Eva-themed RN system;
its current repository describes v6 and tests older Expo/RN combinations than
Gloups. Wix RNUILib provides foundations, component presets and a ThemeManager.
Both deserve consideration for their design systems, but neither supplies the
universal SwiftUI/Compose mapping driving this decision. Their current docs do
not establish SDK 58 compatibility for this project.
[UI Kitten](https://github.com/akveo/react-native-ui-kitten),
[RNUILib](https://github.com/wix/react-native-ui-lib),
[RNUILib setup](https://wix.github.io/react-native-ui-lib/docs/getting-started/setup).

Restyle, Unistyles, NativeWind and Uniwind occupy the styling layer. They can
help implement custom RN components but do not supply the native-adaptive
catalog by themselves. Restyle offers typed theme-based building blocks;
Unistyles extends `StyleSheet` and uses Nitro Modules. Gloups' current tokens
and `StyleSheet` are sufficient for the existing package. Add a styling library
when repeated component needs justify its configuration and dependencies.
[Restyle](https://github.com/Shopify/restyle),
[Unistyles](https://www.unistyl.es/v3/start/introduction/).

**What the universal Button actually does.** This minimal Expo example shows
the platform dispatch; it omits Gloups' loading, theming and sizing policies:

```tsx
import { Button, Host } from "@expo/ui";

export function NativeAction({ onPress }: { onPress: () => void }) {
  return (
    <Host matchContents>
      <Button label="Save changes" onPress={onPress} variant="filled" />
    </Host>
  );
}
```

| Expo universal variant | iOS implementation                        | Android implementation   |
| ---------------------- | ----------------------------------------- | ------------------------ |
| `filled`               | SwiftUI `Button` with `borderedProminent` | Compose `Button`         |
| `outlined`             | SwiftUI `Button` with `bordered`          | Compose `OutlinedButton` |
| `text`                 | SwiftUI `Button` with `plain`             | Compose `TextButton`     |

The shared API includes `label`, custom children, `onPress`, `disabled`, selected
styles, modifiers and test identifiers. Custom children override the label prop.
The mappings above were checked against the published `@expo/ui` 58.0.26 source.
Its npm provenance identifies commit `004bfc41cfd82784da23450101015717c5da74e6`.
[Universal Button API](https://docs.expo.dev/versions/v58.0.0/sdk/ui/universal/button/),
[iOS implementation](https://raw.githubusercontent.com/expo/expo/004bfc41cfd82784da23450101015717c5da74e6/packages/expo-ui/src/universal/Button/index.ios.tsx),
[Android implementation](https://raw.githubusercontent.com/expo/expo/004bfc41cfd82784da23450101015717c5da74e6/packages/expo-ui/src/universal/Button/index.android.tsx),
[npm provenance](https://registry.npmjs.org/-/npm/v1/attestations/@expo%2fui@58.0.26).

**Why retain Gloups-owned exports.** Applications should express product intent
through `@gloups/ui`. Keep `primary`, `secondary`, `tertiary`, destructive tone,
loading and width behavior stable even if the underlying native mapping changes.
Application screens should not need to know which Expo variant or modifier
implements that intent. The current public usage already does this:

```tsx
import { Button } from "@gloups/ui";

<Button
  label="Save changes"
  onPress={saveChanges}
  variant="primary"
  loading={isSaving}
  loadingLabel="Saving changes…"
/>;
```

Keep business operations and asynchronous state in the application. The UI
package renders the pending state and blocks activation; the caller clears it
on success or failure. Use semantic tokens for brand colors, and allow native
shape, typography, feedback and presentation to differ where appropriate.

**Research-time Button adapters.** Before the foundation migration, the
implementation separated shared contract/behavior from native rendering.
Deleted source links below point to the repository revision inspected:

| Responsibility                                          | Existing source                                                                                                                                                                       |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public contract                                         | [ButtonProps](https://github.com/GloupsApp/gloups-health/blob/c76a973b1ba49688f68241cf4b6e5335751ea2bb/packages/ui/src/button.types.ts)                                               |
| Appearance, palette, pending label and activation guard | [Shared state](https://github.com/GloupsApp/gloups-health/blob/c76a973b1ba49688f68241cf4b6e5335751ea2bb/packages/ui/src/use-button-state.ts)                                          |
| SwiftUI role, styles, progress and typography           | [iOS Button](https://github.com/GloupsApp/gloups-health/blob/c76a973b1ba49688f68241cf4b6e5335751ea2bb/packages/ui/src/button.ios.tsx)                                                 |
| Compose variants, explicit colors, padding and progress | [Android Button](https://github.com/GloupsApp/gloups-health/blob/c76a973b1ba49688f68241cf4b6e5335751ea2bb/packages/ui/src/button.android.tsx)                                         |
| Semantic web/catalog rendering                          | [Default Button](https://github.com/GloupsApp/gloups-health/blob/c76a973b1ba49688f68241cf4b6e5335751ea2bb/packages/ui/src/button.tsx)                                                 |
| Shared token source and derived button palette          | [Tokens](../../packages/ui/src/tokens.ts), [Button tokens](https://github.com/GloupsApp/gloups-health/blob/c76a973b1ba49688f68241cf4b6e5335751ea2bb/packages/ui/src/button.tokens.ts) |
| Public exports and platform resolution                  | [Entry point](../../packages/ui/src/index.ts), [Package configuration](../../packages/ui/package.json)                                                                                |

The iOS adapter forwards SwiftUI's destructive role. The universal wrapper's
inspected implementation does not forward it. The Android adapter sets native
`colors` and `contentPadding`; the universal wrapper forwards enabled state,
press handling and modifiers, with no equivalent direct props for those values.
Loading content can be composed, so it is not inherently impossible in the
universal layer. Preserving the entire current contract is the reason to retain
the adapters, rather than the existence of two source files.
[SwiftUI Button](https://docs.expo.dev/versions/v58.0.0/sdk/ui/swift-ui/button/),
[Compose Button](https://docs.expo.dev/versions/v58.0.0/sdk/ui/jetpack-compose/button/).

**Theming needs an explicit mapping.** `Host seedColor` is a palette seed on
Android and a tint on iOS. It does not guarantee an exact Gloups palette on
every surface. Android's native Host has `colorOverrides` for individual
Material roles; this is outside the documented shared Host contract. Preserve
an internal Android adapter when exact active, disabled and foreground colors
matter. Keep source tokens in TypeScript and derive native theme values from
them, avoiding a second independent palette.
[Universal Host theming](https://docs.expo.dev/versions/v58.0.0/sdk/ui/universal/host/),
[Compose Host](https://docs.expo.dev/versions/v58.0.0/sdk/ui/jetpack-compose/host/).

An internal theme provider could share selected appearance and token values
across components as the package grows. It would not replace the native Host
boundary. Retain per-component `colorScheme` overrides for catalog previews.

**Layout boundaries affect the component design.** Expo UI uses its own native
layout context. Flexbox applies to the Host; its native subtree uses universal
Row/Column or platform stacks. A React Native View or ScrollView inside that
subtree returns to RN rendering, and a subsequent Expo UI control needs another
Host. A single provider or Host at the app root cannot cover every mixed tree.
Universal styles translate a supported subset of RN properties to native
modifiers; they do not add Yoga layout inside that native subtree.
Use `RNHostView` when intentionally embedding RN content in native layouts.
[Host interop](https://docs.expo.dev/versions/v58.0.0/sdk/ui/universal/host/),
[RNHostView](https://docs.expo.dev/versions/v58.0.0/sdk/ui/universal/rnhostview/).

For drop-in components used in ordinary RN screens, keep an internal Host, as
Button currently does. For a larger native form or settings section, use one
coherent native subtree behind a Gloups composition component. Avoid exposing
arbitrary RN children as though every layout combination were interchangeable.
Do not optimize Host count without measuring the actual screen.

Size native content deliberately: a content-sized Host is appropriate for a
button, while scrollable native content needs bounded space. Validate safe-area,
keyboard, full-width and intrinsic sizing on each OS. Exact native styling also
depends on OS support; using Expo UI does not automatically opt every component
into the newest visual treatment.
[Compose sizing](https://docs.expo.dev/versions/v58.0.0/sdk/ui/jetpack-compose/host/),
[SwiftUI sizing](https://docs.expo.dev/versions/v58.0.0/sdk/ui/swift-ui/host/).

**How to extend the library.** This is a proposed implementation order, not a
claim that these components have been added:

1. Keep Button's public contract and current adapters. Compare a universal
   prototype only if it can preserve roles, colors, loading, sizing and
   accessibility with less code.
2. When a real screen needs them, use Switch and Slider as the first
   universal-backed controls. Encapsulate Host sizing and token mapping, and
   give each a Gloups-owned typed contract.
3. Add TextField and FieldGroup with explicit label, error, help text, secure
   entry, keyboard, focus and autofill requirements. Check the universal API
   against that contract before deciding whether a native adapter is needed.
4. Add Picker, menus and sheets when a real screen needs them. Let each OS use
   an appropriate presentation; share selection and dismissal semantics.
5. Build product cards, metrics, charts and custom layouts from RN or other
   suitable primitives. Reuse Gloups tokens throughout. Adopt additional copied
   components selectively if this layer becomes large.
6. Migrate remaining product uses of RN's basic Button when their behavior fits
   the shared contract. Keep navigation and authentication concerns outside UI.

Some native APIs will still require platform implementations. Expo UI can also
be extended with native components and modifiers through Expo Modules; those
extensions need native builds. Prefer the documented extension mechanism over
forking the entire UI library.
[SwiftUI extensions](https://docs.expo.dev/versions/v58.0.0/sdk/ui/swift-ui/extending/),
[Compose extensions](https://docs.expo.dev/versions/v58.0.0/sdk/ui/jetpack-compose/extending/).

**Validation and limits.** The repository currently pins Expo `58.0.22`,
`@expo/ui` `58.0.26`, React Native `0.88.1` and React `19.3.0` in the
[mobile package](../../apps/mobile/package.json). The source audit found
existing Button stories covering variants, destructive tone, pending/disabled
states, long labels, width and both appearances. These are valuable fixtures,
but source and web checks cannot prove native geometry or screen-reader output.
[Button stories](https://github.com/GloupsApp/gloups-health/blob/c76a973b1ba49688f68241cf4b6e5335751ea2bb/apps/mobile/.rnstorybook/stories/components/buttons/button.stories.tsx),
[Saving recipe](../../apps/mobile/.rnstorybook/stories/recipes/saving-changes.stories.tsx).

For implementation changes, run `bun run typecheck`, `bun run check`,
`bun run ui:test:web` and `bun run storybook:build`. Review actual iOS and Android
builds for disabled/pending activation, long localized labels, large fonts,
light/dark appearance, 48-point/dp minimum targets, VoiceOver and TalkBack.
Preserve at least 4.5:1 button foreground contrast. Check input focus, keyboard
and dismissal behavior when adding fields and overlays.
[UI guidance](../../packages/ui/AGENTS.md),
[Mobile guidance](../../apps/mobile/AGENTS.md).

This study did not run or visually validate native builds. At research time,
workspace dependencies were absent and the default Bun was `1.4.2` against the
repository pin of `1.4.4`, so the formatting command could not run. No
alternative's performance, bundle cost or full accessibility was measured.
The recommendation follows documented capabilities and the existing source
architecture; the validation above applies to future implementation work.
