# Ultracite profiles

Add `@gloups/ultracite-config` as a `workspace:*` development dependency.

| Export                | Use                                                       |
| --------------------- | --------------------------------------------------------- |
| `oxlint/base`         | Shared lint rules for the API and tooling                 |
| `oxlint/react`        | Base rules plus React and hooks rules                     |
| `oxfmt`               | Shared formatting                                         |
| `eslint/react-native` | Framework checks for mobile, mobile observability, and UI |

The [root Vite+ config](../../vite.config.ts) scopes the profiles, owns
local overrides, and defines staged checks. Keep Nest decorator and
Army test allowances at those scopes. React Native ESLint covers
framework rules missing from the pinned Oxlint preset.

Run `bun run check` for lint and formatting, `bun run fix` to apply
fixes, or `bun run lint:frameworks` for framework checks alone.
`bun run check:lint-comments` rejects inline lint suppressions in authored
source, including untracked files. Generated contracts keep the
generator's comments.

Run `bun run typecheck` for the compiler projects. Vite+'s type checking
is disabled so the existing source, generated code, tests, and Storybook
projects control their own settings.
