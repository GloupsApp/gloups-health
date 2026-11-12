# Gloups

Gloups is a wellness companion for iOS and Android.

| Package         | Contents                                         |
| --------------- | ------------------------------------------------ |
| `gloups-server` | Effect HTTP API and PostgreSQL persistence       |
| `gloups-mobile` | Expo mobile app                                  |
| `gloups-e2e`    | Acceptance test placeholder                      |
| `gloups-docker` | Local development Docker services                |
| `gloups-front`  | Astro landing page                               |
| `gloups-cli`    | CLI placeholder                                  |
| `gloups-shared` | Imported HTTP contracts and shared configuration |
| `gloups-ui`     | Shared Expo UI components and theme              |

Nx projects live under `packages/`. Run `bun run nx show projects` to list
them or `bun run nx graph` to see their dependencies. See [AGENTS.md](AGENTS.md)
for repository conventions.

See [Run the API locally](packages/gloups-server/README.md) for the server setup.
The [security audit of 2026-11-08](docs/security-audit-2026-11-08.md) lists the
open leads that still need validation.

## Install and verify

Use the versions of Bun and Node pinned in the [CI workflow](.github/workflows/ci.yml).

```sh
bun install --frozen-lockfile
bun run check
bun run typecheck
bun run contracts:check
bun run ui:test:web
```

The Prose lint job reports advisory `write-good` findings on changed
Markdown and MDX lines in pull requests. To check a file locally, install
[Vale 3.26.0](https://github.com/vale-cli/vale/releases/tag/v3.26.0) and run
these commands from the repository root.

```sh
vale --no-global sync
vale --no-global README.md
```
