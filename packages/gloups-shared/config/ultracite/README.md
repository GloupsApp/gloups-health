# Ultracite profiles

| File              | Use                                                            |
| ----------------- | -------------------------------------------------------------- |
| `base.ts`         | Shared lint rules outside the imported API and mobile packages |
| `react.ts`        | Base rules plus React and hooks rules                          |
| `format.ts`       | Shared formatting                                              |
| `react-native.ts` | Framework checks for React Native                              |

The [root Vite+ config](../../../../vite.config.ts) scopes the profiles, owns
local overrides, and defines staged checks. React Native ESLint covers
framework rules missing from the pinned Oxlint preset.

Run `bun run check` for lint and formatting, `bun run fix` to apply
fixes, or `bun run lint:frameworks` for framework checks alone.

Run `bun run typecheck` for the compiler projects. The root config disables
Vite+'s type checker so the existing source, generated code, and test
projects control their own settings.
