# Gloups

Bun and TypeScript monorepo. The active account slice uses a NestJS API and an
Expo iOS/Android app. Shared packages provide contracts, UI, and compiler/lint
configuration. The Gloups landing page runs in the Blume docs workspace; the web
scaffold has its own status below.

## Find the applicable instructions

This file applies across the repository. Before changing a file, read the
`AGENTS.md` files along its directory path; deeper guidance specializes the
parent rules. For changes across workspaces, read each affected scope. Follow
the links relevant to the task rather than loading every scope.

| Scope                                           | Guidance                                                     |
| ----------------------------------------------- | ------------------------------------------------------------ |
| API, authentication, database                   | [apps/api/AGENTS.md](apps/api/AGENTS.md)                     |
| Mobile app and Storybook                        | [apps/mobile/AGENTS.md](apps/mobile/AGENTS.md)               |
| Gloups landing page (Blume)                     | [apps/docs/AGENTS.md](apps/docs/AGENTS.md)                   |
| Web scaffold                                    | [apps/web/AGENTS.md](apps/web/AGENTS.md)                     |
| Shared packages and configuration               | [packages/AGENTS.md](packages/AGENTS.md)                     |
| Zod schemas and generated SDK                   | [packages/contracts/AGENTS.md](packages/contracts/AGENTS.md) |
| Shared UI and theme tokens                      | [packages/ui/AGENTS.md](packages/ui/AGENTS.md)               |
| Tooling, architecture gates, task configuration | [tools/AGENTS.md](tools/AGENTS.md)                           |
| API and native acceptance tests                 | [e2e/AGENTS.md](e2e/AGENTS.md)                               |

## Workspace commands

Run commands from the repository root unless a scope says otherwise. Use the
Bun pin in `.bun-version` / `package.json` and the Node pin in
`apps/api/.node-version`; CI and Docker must stay aligned with those pins.

| Task                                          | Command                         |
| --------------------------------------------- | ------------------------------- |
| Install locked dependencies                   | `bun install --frozen-lockfile` |
| Format, lint, and framework checks            | `bun run check`                 |
| Compiler checks across workspaces and tooling | `bun run typecheck`             |
| Formatting only                               | `bun run format:check`          |

Use the existing root scripts and Vite+ tasks. `check` and `typecheck` are
separate gates. Scoped guides list the behavior checks for their code; select
those relevant to the change. For documentation-only edits, check formatting,
local links, and `git diff --check`. Report checks actually run and any missing
prerequisites. The [CI workflow](.github/workflows/ci.yml) defines the full gate.

## Shared conventions

- Fix lint findings in authored code without inline suppression comments.
  `bun run check:lint-comments` enforces this in checks and pre-commit validation.
- Keep dependencies exactly pinned and internal dependencies on `workspace:*`.
  Commit `bun.lock` with dependency changes; preserve the existing security
  overrides and CI/image pins. See [dependency maintenance](README.md#dependency-maintenance).
- Consume shared packages through their public exports. Regenerate committed
  SDK artifacts through the contracts generator; keep build output, native
  projects, and local configuration out of commits as defined by `.gitignore`.
- Use synthetic accounts and fixtures. Keep credentials, signing material,
  tokens, and personal health data out of source, logs, and test artifacts.
- Record meaningful shared-package changes with the existing
  [Changesets workflow](.changeset/README.md).

## Production metrics

Use the shared `grafana` MCP server for production dashboards and metrics.
[Grafana MCP setup](docs/grafana-mcp.md) covers Cloudflare SSH access and client
configuration. Access is read-only; Grafana credentials stay on the server.

The connected PostHog Gloups project provides anonymous cross-stack operation
outcomes. Follow [PostHog context](docs/posthog.md) for the event contract,
privacy limits and request-to-Grafana investigation path. Unique people,
account funnels and retention cannot be inferred from per-request/event IDs.

## Maintaining these instructions

`AGENTS.md` is the canonical guidance for Codex/ChatGPT and Claude. The root
`CLAUDE.md` contains only `@AGENTS.md`, using Claude's
[supported import mechanism](https://code.claude.com/docs/en/memory#import-additional-files).
This root guide directs both models to read the applicable nested `AGENTS.md`
files. When adding a scope, link its guide here; keep `CLAUDE.md` at the root.
Codex also uses
[directory-scoped AGENTS.md discovery](https://developers.openai.com/codex/guides/agents-md).

Keep repository-wide rules here and specific rules near their code. Write
concrete commands and consequential invariants; link to runbooks for setup and
background. Update guidance when the behavior it describes changes, and avoid
duplicating parent rules, tool defaults, or temporary task notes.
