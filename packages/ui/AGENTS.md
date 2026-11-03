# Universal UI

This package owns presentation primitives and theme data. Keep account state,
authentication, navigation, networking, and storage in their owning application.

## Platform and appearance rules

- React and React Native remain peers supplied by consumers. Preserve compiled
  ESM/declaration exports and the native source export used by Metro.
- Mirror Expo UI's universal public API through `export * from "@expo/ui"`.
  Preserve upstream component identities, props and defaults. Gloups
  presentation components use Gloups-prefixed names and stay independent of
  application routes and state.
- Keep the unmodified Expo Router native tabs export in `@gloups/ui/native-tabs`.
  Native tab layouts, triggers, icons, and navigation state belong to the
  consuming application. SwiftUI and Compose APIs stay outside this package.
- `src/tokens.ts` owns the local Gloups palette and semantic themes. Use semantic
  roles for interface styling and named colors for intentional accents. Keep
  theme seed values derived from these tokens. `Host` owns native appearance;
  a seed generates native colors rather than an exact palette on every OS.
- When syncing upstream theme values, use a fixed source revision, update the
  provenance comment, and verify contrast and both appearances. See the
  [theme instructions](README.md#gloups-theme).
- Pending behavior, activation guards and accessible status belong to the
  consuming application. Review native sizing, scalable fonts, touch targets
  and screen readers in actual platform builds; upstream defaults do not
  guarantee Gloups-specific geometry or contrast. Semantic foreground/background
  token pairs used for normal text must retain at least 4.5:1 contrast.

## Verification and documentation

Run from the repository root:

- `bun run ui:test:web` builds and tests the compiled public export through the
  real React Native Web adapter, including upstream export identity, native
  Host boundaries on web, semantics and token contrast.
- `bun run typecheck` and `bun run check` check source and consumers.
- `bun run storybook:build` verifies the component catalog exports.

Maintain examples and component states in the
[mobile Storybook](../../apps/mobile/README.md), importing the public package
export. Review native sizing, gestures, Dynamic Type, VoiceOver, and TalkBack
on the actual platforms for component behavior changes. See the
[package README](README.md) for the component API and platform setup.
