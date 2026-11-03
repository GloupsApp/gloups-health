# Gloups

Gloups is a private Bun and TypeScript monorepo. Work from the repository root
unless a command names another directory.

## Find the rules for your change

Read the applicable `AGENTS.md` files along each path you change. For
cross-workspace changes, follow the guidance in each affected scope.

| Scope                                       | Guide                             |
| ------------------------------------------- | --------------------------------- |
| NestJS API, domain logic, database          | [API](apps/api/AGENTS.md)         |
| Expo app for iOS and Android, Storybook     | [Mobile](apps/mobile/AGENTS.md)   |
| Blume landing page                          | [Docs app](apps/docs/AGENTS.md)   |
| Contracts, UI, observability, shared config | [Packages](packages/AGENTS.md)    |
| Architecture checks and workspace tasks     | [Tooling](tools/AGENTS.md)        |
| API and native acceptance tests             | [Acceptance tests](e2e/AGENTS.md) |

## Work and verify

- Use the Bun version in [`.bun-version`](.bun-version) and the Node version in
  [`apps/api/.node-version`](apps/api/.node-version). Install with
  `bun install --frozen-lockfile`. See the [local setup](README.md#run-locally)
  for the API, mobile app, and test inbox.
- For code changes, run `bun run check`, `bun run typecheck`, and the behavior
  checks in the affected guides. Fix lint findings in authored code without
  inline suppressions. For Markdown-only changes, run `bun run format:check`,
  verify local links, and run `git diff --check`.
- Pin dependency versions exactly and declare internal dependencies as
  `workspace:*`. Commit `bun.lock` with dependency changes. Follow
  [dependency maintenance](docs/dependency-maintenance.md) for overrides,
  toolchain pins, and security checks.
- Use public workspace exports and regenerate committed SDK artifacts with the
  [contracts generator](packages/contracts/AGENTS.md). Record meaningful
  shared-package changes with [Changesets](.changeset/README.md).
- Use synthetic accounts and fixtures. Keep secrets, signing material, and
  personal health data out of source, logs, and test artifacts. Follow
  [`.gitignore`](.gitignore) for local configuration and generated output.
- Query production telemetry through the read-only [Grafana MCP](docs/grafana-mcp.md).
  Use [PostHog](docs/posthog.md) for anonymous operation and screen events.
  Request and event IDs support investigation within their documented limits.

Report the checks you ran and any missing prerequisites. The
[CI workflow](.github/workflows/ci.yml) lists the full gate.

## Maintain these guides

Keep shared rules here and scope-specific rules near the code. Link new scopes
from their nearest parent guide. Put setup steps, design rationale, and
historical evidence in human docs. Keep [`CLAUDE.md`](CLAUDE.md) as
`@AGENTS.md` so both clients share the root instructions.
