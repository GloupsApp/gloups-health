# Gloups

Gloups is a private Bun and TypeScript monorepo. Nx projects live directly under
`packages/`. Work from the repository root unless a command names another
directory.

## Find the rules for your change

Read the applicable `AGENTS.md` files along each path you change. For
cross-workspace changes, follow the guidance in each affected scope.

| Scope                                   | Guide                                             |
| --------------------------------------- | ------------------------------------------------- |
| NestJS API, domain logic, database      | [API](packages/gloups-server/AGENTS.md)           |
| Expo app for iOS and Android, Storybook | [Mobile](packages/gloups-mobile/AGENTS.md)        |
| Blume landing page                      | [Docs app](packages/gloups-docs/AGENTS.md)        |
| Contracts, UI, and observability        | [Packages](packages/AGENTS.md)                    |
| API and native acceptance tests         | [Acceptance tests](packages/gloups-e2e/AGENTS.md) |

## Work and verify

- Use the Bun version in [`.bun-version`](.bun-version) and the Node version in
  [`packages/gloups-server/.node-version`](packages/gloups-server/.node-version). Install with
  `bun install --frozen-lockfile`. See the [local setup](README.md#run-locally)
  for the API and mobile app.
- For code changes, run `bun run check`, `bun run typecheck`, and the behavior
  checks in the affected guides. Fix lint findings in authored code without
  inline suppressions. For Markdown-only changes, run `bun run format:check`,
  verify local links, and run `git diff --check`.
- Pin dependency versions exactly and declare internal dependencies as
  `workspace:*`. Commit `bun.lock` with dependency changes. Follow
  [dependency maintenance](docs/dependency-maintenance.md) for overrides,
  toolchain pins, and security checks.
- Define Nx target defaults in [`nx.json`](nx.json) and package targets in
  `project.json`. Declare build dependencies and cache outputs there. Keep
  development servers, tests, Blume builds, and environment-dependent Expo
  exports uncached.
- Use public workspace exports and regenerate committed SDK artifacts with the
  [contracts generator](packages/gloups-shared/contracts/AGENTS.md). Record meaningful
  shared-package changes with [Changesets](.changeset/README.md).
- Use synthetic accounts and fixtures. Keep secrets, signing material, and
  personal health data out of source, logs, and test artifacts. Follow
  [`.gitignore`](.gitignore) for local configuration and generated output.
- Query production telemetry through [private Grafana](docs/grafana.md).
  Use [PostHog](docs/posthog.md) for anonymous operation and screen events.
  Request and event IDs support investigation within their documented limits.

Report the checks you ran and any missing prerequisites. The
[CI workflow](.github/workflows/ci.yml) lists the full gate.

## Maintain these guides

Keep shared rules here and scope-specific rules near the code. Link new scopes
from their nearest parent guide. Put setup steps, design rationale, and
historical evidence in human docs. Keep [`CLAUDE.md`](CLAUDE.md) as
`@AGENTS.md` so both clients share the root instructions.
