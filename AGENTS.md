# Gloups

Gloups is a private Bun and TypeScript monorepo. Nx projects live directly under
`packages/`. Work from the repository root unless a command names another
directory.

## Find the rules for your change

Read the applicable `AGENTS.md` files along each path you change. For
cross-workspace changes, follow the guidance in each affected scope.

See the [package guides](packages/AGENTS.md) for contracts, UI, and
observability.

## Work and verify

- Use the Bun version in [`.bun-version`](.bun-version) and the Node version in
  the [CI workflow](.github/workflows/ci.yml). Install with
  `bun install --frozen-lockfile`.
- For code changes, run `bun run check`, `bun run typecheck`, and the behavior
  checks in the affected guides. Fix lint findings in authored code without
  inline suppressions. For Markdown-only changes, run `bun run format:check`,
  verify local links, and run `git diff --check`.
- Pin dependency versions exactly and declare internal dependencies as
  `workspace:*`. Commit `bun.lock` with dependency changes.
- Define Nx target defaults in [`nx.json`](nx.json) and package targets in
  `project.json`. Declare build dependencies and cache outputs there. Keep
  tests uncached.
- Use public workspace exports and regenerate committed SDK artifacts with the
  [contracts generator](packages/gloups-shared/contracts/AGENTS.md). Record meaningful
  shared-package changes with [Changesets](.changeset/README.md).
- Use synthetic accounts and fixtures. Keep secrets, signing material, and
  personal health data out of source, logs, and test artifacts. Follow
  [`.gitignore`](.gitignore) for local configuration and generated output.
- Query production telemetry through private Grafana. Use PostHog for
  anonymous operation and screen events.

Report the checks you ran and any missing prerequisites. The
[CI workflow](.github/workflows/ci.yml) lists the full gate.

## Maintain these guides

Keep shared rules here and scope-specific rules near the code. Link new scopes
from their nearest parent guide. Put setup steps, design rationale, and
historical evidence in human docs. Keep [`CLAUDE.md`](CLAUDE.md) as
`@AGENTS.md` so both clients share the root instructions.
