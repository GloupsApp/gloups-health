# TypeScript presets

Extend the appropriate preset by its path from the consuming `tsconfig.json`.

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
consumer. The `expo.json` preset also extends Expo's base config. Validate
changes with `bun run typecheck` and affected consumer builds.
