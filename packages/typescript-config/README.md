# TypeScript presets

Add `@gloups/typescript-config` as a `workspace:*` development dependency
and extend the preset by package name.

| Preset                      | Use                                       |
| --------------------------- | ----------------------------------------- |
| `base.json`                 | Strict defaults                           |
| `node.json`                 | Node scripts and tooling                  |
| `nestjs.json`               | Nest API with decorator metadata          |
| `expo.json`                 | Expo app with the strict baseline         |
| `library.json`              | ESM and declarations for shared libraries |
| `react-library.json`        | Libraries with JSX and React types        |
| `react-native-library.json` | Universal React Native and web UI         |

Keep aliases, includes, output paths, and narrow vendor exceptions in the
consumer. Expo is an optional peer for `expo.json`. Validate changes with
`bun run typecheck` and affected consumer builds.
