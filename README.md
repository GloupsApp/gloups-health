# Gloups

Gloups is a wellness companion for iOS and Android.

| Package         | Contents                                                |
| --------------- | ------------------------------------------------------- |
| `gloups-server` | API placeholder                                         |
| `gloups-mobile` | Mobile app placeholder                                  |
| `gloups-e2e`    | Acceptance test placeholder                             |
| `gloups-docker` | Docker configuration placeholder                        |
| `gloups-front`  | Web frontend placeholder                                |
| `gloups-cli`    | CLI placeholder                                         |
| `gloups-shared` | HTTP contracts, generated SDK, and mobile observability |
| `gloups-ui`     | Shared Expo UI components and theme                     |

Nx projects live under `packages/`. Run `bun run nx show projects` to list
them or `bun run nx graph` to see their dependencies. See [AGENTS.md](AGENTS.md)
for repository conventions.

## Install and verify

Use the versions of Bun and Node pinned in the [CI workflow](.github/workflows/ci.yml).

```sh
bun install --frozen-lockfile
bun run check
bun run typecheck
bun run contracts:check
bun run nx run gloups-shared:test:unit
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
