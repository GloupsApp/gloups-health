# Ultracite profiles

| File              | Use                                                       |
| ----------------- | --------------------------------------------------------- |
| `base.ts`         | Shared lint rules for the API and tooling                 |
| `react.ts`        | Base rules plus React and hooks rules                     |
| `format.ts`       | Shared formatting                                         |
| `react-native.ts` | Framework checks for mobile, mobile observability, and UI |

The [root Vite+ config](../../../../vite.config.ts) scopes the profiles, owns
local overrides, and defines staged checks. Keep Nest decorator and
Army test allowances at those scopes. React Native ESLint covers
framework rules missing from the pinned Oxlint preset.

Run `bun run check` for lint and formatting, `bun run fix` to apply
fixes, or `bun run lint:frameworks` for framework checks alone.

Run `bun run typecheck` for the compiler projects. The root config disables
Vite+'s type checker so the existing source, generated code, tests, and
Storybook projects control their own settings.
