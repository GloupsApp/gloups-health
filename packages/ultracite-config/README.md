# Ultracite configuration

`@gloups/ultracite-config` owns reusable Ultracite lint and format profiles using Vite+ `1.4.0`'s bundled Oxlint/Oxfmt types. Workspaces declare it as a `workspace:*` development dependency. The root `vite.config.ts` composes shared profiles and scopes rules to each framework.

| Export                | Purpose                                                  |
| --------------------- | -------------------------------------------------------- |
| `oxlint/base`         | Ultracite core and anti-slop rules; Node tooling and API |
| `oxlint/react`        | Base plus React and hooks rules; Expo and UI             |
| `oxfmt`               | Shared Ultracite formatting                              |
| `eslint/react-native` | Ultracite React Native rules; Expo and universal UI      |

Run `bun run check` at the root. It runs Vite+'s formatting/lint checks with the Ultracite profiles and the React Native ESLint checks. `bun run fix` applies formatting and lint fixes; `bun run lint:frameworks` runs the React Native checks alone. The root scripts also work through `bunx vp run check` and `bunx vp run fix`. Fixes are never cached.

The root Vite+ config owns lint overrides, formatter configuration, and staged commands. The shared base retains environment, ignore patterns, and settings. React rules apply to mobile and UI. The API's decorated-module allowance is local to its Nest entry point and module files. Army's sequential-test allowances stay local to the API acceptance paths. Husky runs `bun run staged`, then the framework checks.

Authored source must pass without inline lint suppressions. `bun run check:lint-comments` rejects Oxlint and ESLint disable directives in real JavaScript/TypeScript comments, including untracked source files. It runs before checks, fixes, lint, and staged checks, so a directive cannot suppress the gate itself. Generated contracts retain their generator's comments. The shared Oxlint profile also reports unused disable directives as errors.

Vite+'s `typeAware` and `typeCheck` options are disabled; `bun run typecheck` retains the existing compiler projects for source, tests, generated code, and Storybook. Keep the root Vite/Vitest overrides aligned with the pinned Vite+ release and its bundled Vitest `5.0.5` when upgrading.

The API uses the shared Oxlint base profile. Nest conventions follow the [official CLI guidance](https://docs.nestjs.com/cli/overview) and framework documentation, with compiler checks, the owned architecture gate and application tests enforcing Gloups' invariants.

Ultracite 8.1.0 has no implemented React Native rules in its Oxlint framework preset. The complementary ESLint command therefore runs the React Native preset on mobile and UI source. It does not repeat shared core rules. Keep both commands in the root check and pre-commit flow.

Authored profiles and workspace configuration use TypeScript and are included in workspace compiler checks. ESLint loads them through the pinned `jiti` dependency. Ultracite's JavaScript ESLint presets lack declarations, so narrow declarations describe their public `Linter.Config` contract; authored profile composition is checked against that contract. These declarations do not disable checking of authored configuration.

The React Native profile recognizes the shared `Heading` as a Text component. Colour literals belong in the UI token module rather than screen styles. Framework-specific findings fail at error severity, and the command rejects warnings too.
