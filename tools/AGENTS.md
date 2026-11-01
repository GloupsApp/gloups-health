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

## Doctor gate

- Preserve the full current-project scan without consulting Git history.
  `bun run check:nest` requires 100/100, zero findings at every severity, and
  zero scanner or rule failures. Pre-commit and CI use the same gate.
- The policy scans repository files, including documentation. Keep suppression
  directives out of examples as well as source. Do not disable rules,
  categories, coverage, or report surfaces; fix the cause of a finding.
- Configuration may add custom rules, disable telemetry, or require a perfect
  score. Keep policy regressions in
  [`nest-doctor-policy.test.ts`](nest-doctor-policy.test.ts).
- The [doctor workflow](../.agents/nestjs-doctor/SKILL.md) explains diagnosis and
  the pinned local scanner.

## Fixtures and validation

- Harnesses own the processes, ports, containers, and volumes they create;
  release those resources in cleanup paths, including failures. Preserve local
  setup's exclusive file creation and restricted secret-file permissions.
- Keep Grafana launcher behavior aligned with the
  [server and client setup](../docs/grafana-mcp.md).
- Run the relevant existing Node unit tests when changing tooling behavior,
  plus `bun run typecheck`. For dependency override changes, run
  `bun run test:dependencies` against the real consumers.
