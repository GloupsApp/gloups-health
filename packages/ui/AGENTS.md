# Universal UI

- Re-export Expo UI's universal API through `export * from "@expo/ui"`.
  Preserve upstream identities, props, and defaults. Use Gloups-prefixed
  names for shared presentation. App state, networking, and navigation
  belong to consumers.
- Keep `@gloups/ui/native-tabs` a direct Expo Router export. Let the app
  own the route layouts, triggers, labels, and icons. Keep SwiftUI and
  Compose imports outside this package.
- Preserve peer dependencies, compiled ESM and declarations, and Metro's
  native source export. Review the public package exports when changing
  compiler outputs.
- Use semantic roles from [`src/tokens.ts`](src/tokens.ts) for styling and named
  colors for accents. Keep normal-text token pairs at 4.5:1 or better.
  Review generated native palettes separately in light and dark appearance.
  Keep theme provenance pinned to a source revision.
- Use Expo UI's `Host` for native appearance and layout boundaries. Let the
  consuming app own pending state, repeat-tap guards, and accessible status.
  Add examples to the [mobile Storybook](../../apps/mobile/README.md).

Run `bun run ui:test:web` against the compiled export and
`bun run storybook:build` for catalog bundles. Review native layout,
gestures, large text, VoiceOver, and TalkBack on devices or simulators.
See the [package README](README.md) for usage.
