# Repository tooling

- Register API files, public exports, and permitted framework dependencies
  in [`architecture-policy.ts`](architecture-policy.ts). Follow the
  [API guide](../apps/api/AGENTS.md). Update the
  [regression fixtures](architecture-checker.test.ts) when changing a boundary
  rule. Run `bun run check:boundaries`.
- Define shared Vite+ tasks in [`vite-tasks.ts`](vite-tasks.ts). Order dependency
  builds before consumers. Cache deterministic work with complete inputs,
  outputs, and environment keys. Keep servers, previews, tests, and mutating
  tasks uncached. Blume builds regenerate the dependency symlink for preview.
- Keep tool, acceptance, and generator compiler settings in
  [`tsconfig.json`](tsconfig.json). Keep [root aliases](../tsconfig.paths.json)
  aligned with the API compiler. Preserve extensionless source imports
  and emitted ESM rewriting.
- Keep `check:lint-comments` in checks, fixes, lint, and staged validation.
  Use `bun run typecheck` and relevant Node tests after tooling changes.
  Run `bun run test:dependencies` for override changes.
- Clean up processes, ports, containers, and volumes created by tooling,
  including on failure. Preserve exclusive file creation and restricted
  secret permissions in local setup. Keep the Grafana launcher aligned with
  the [MCP runbook](../docs/grafana-mcp.md).
