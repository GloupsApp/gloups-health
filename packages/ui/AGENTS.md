# Universal UI

This package owns presentation primitives and theme data. Keep account state,
authentication, navigation, networking, and storage in their owning application.

## Platform and appearance rules

- React and React Native remain peers supplied by consumers. Preserve compiled
  ESM/declaration exports and the native source export used by Metro.
- Use platform files for native APIs. The default `button.tsx` is the web
  implementation and must not import native Expo UI modules.
- `src/tokens.ts` owns the local Gloups palette and semantic themes. Use semantic
  roles for interface styling and named colors for intentional accents. Keep
  button colors derived from these tokens.
- When syncing upstream theme values, use a fixed source revision, update the
  provenance comment, and verify contrast and both appearances. See the
  [theme instructions](README.md#gloups-theme).
- Preserve disabled/loading activation guards, accessible labels and pending
  states, wrapping labels, scalable native fonts, and 48-point/dp minimum touch
  targets. Button foregrounds must retain at least 4.5:1 contrast.

## Verification and documentation

Run from the repository root:

- `bun run ui:test:web` builds and tests the compiled public export through the
  real React Native Web adapter, including semantics and contrast.
- `bun run typecheck` and `bun run check` check source and consumers.
- `bun run storybook:build` verifies the component catalog exports.

Maintain examples and component states in the
[mobile Storybook](../../apps/mobile/README.md), importing the public package
export. Review native sizing, gestures, Dynamic Type, VoiceOver, and TalkBack
on the actual platforms for component behavior changes. See the
[package README](README.md) for the component API and platform setup.
