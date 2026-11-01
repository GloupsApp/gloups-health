# Repository tooling

Run commands from the repository root. Tooling, acceptance tests, and the
contracts generator share [`tools/tsconfig.json`](tsconfig.json); root aliases
live in [`tsconfig.paths.json`](../tsconfig.paths.json).

## Architecture enforcement

- [`architecture-policy.ts`](architecture-policy.ts) explicitly assigns each
  API source file to a feature and responsibility. Update its public contracts,
  Nest provider exports, and permitted framework modules deliberately when the
  API changes; folder names never grant access.
- Keep policy changes consistent with the
  [API architecture rules](../apps/api/AGENTS.md). Extend regression fixtures in
  [`architecture-checker.test.ts`](architecture-checker.test.ts) when changing
  the checker or adding a new boundary rule.
- `bun run check:boundaries` runs the checker and its regression fixtures.

## Task and compiler configuration

- Use [`vite-tasks.ts`](vite-tasks.ts) for workspace task definitions. Compile
  and typecheck tasks build and check their workspace dependencies first.
- Cache deterministic builds and typechecks with complete outputs and inputs,
  including relevant environment variables. Keep servers, previews, tests, and
  mutating tasks uncached. Blume builds stay uncached because their dependency
  symlink is not restored by the task cache.
- Keep the root test aliases and API compiler aliases aligned. Preserve the
  API's extensionless authored imports and emitted alias rewriting.
- Keep TypeScript validation in compiler projects; Vite+ formatting and lint
  checks do not replace `bun run typecheck`.
- Authored source must pass without inline lint suppressions. Run
  `bun run check:lint-comments` to check real source comments and its regression
  cases; keep this gate in checks, fixes, lint, and staged validation.

## Fixtures and validation

- Harnesses own the processes, ports, containers, and volumes they create;
  release those resources in cleanup paths, including failures. Preserve local
  setup's exclusive file creation and restricted secret-file permissions.
- Keep Grafana launcher behavior aligned with the
  [server and client setup](../docs/grafana-mcp.md).
- Run the relevant existing Node unit tests when changing tooling behavior,
  plus `bun run typecheck`. For dependency override changes, run
  `bun run test:dependencies` against the real consumers.
