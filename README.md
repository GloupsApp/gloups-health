# Gloups

Gloups is a wellness companion for iOS and Android.

| Package         | Contents                                                       |
| --------------- | -------------------------------------------------------------- |
| `gloups-server` | Effect HTTP API, Cloudflare Worker, and PostgreSQL persistence |
| `gloups-web`    | Native Effect UI web app at `my.gloups.app`                    |
| `gloups-mobile` | Expo mobile app                                                |
| `gloups-e2e`    | Acceptance test placeholder                                    |
| `gloups-docker` | Local development Docker services                              |
| `gloups-front`  | Astro landing page at `gloups.app`                             |
| `gloups-cli`    | CLI placeholder                                                |
| `gloups-shared` | Imported HTTP contracts and shared configuration               |
| `gloups-ui`     | Shared Expo UI components and theme                            |

Nx projects live under `packages/`. Run `bun run nx show projects` to list
them or `bun run nx graph` to see their dependencies. See [AGENTS.md](AGENTS.md)
for repository conventions.

See [Run the API locally](packages/gloups-server/README.md) for the server setup.
The [security audit of 2026-11-08](docs/security-audit-2026-11-08.md) lists the
open leads that still need validation.

## Deploy with Alchemy

Production infrastructure is declared in [`alchemy.run.ts`](alchemy.run.ts) and
deploys `gloups-server` (`api.gloups.app`), `gloups-web` (`my.gloups.app`), and
`gloups-front` (`gloups.app`) to Cloudflare Workers, backed by Neon EU
PostgreSQL (via Hyperdrive), EU R2 buckets, Cloudflare Analytics Engine, and
Axiom OTLP observability.

Configure Alchemy credentials once per developer machine:

```sh
bun alchemy profile edit --add Cloudflare --add Neon --add Axiom
```

Run the stack locally, preview a plan, or deploy a stage:

```sh
bun run dev                        # local workerd + Vite + Astro dev servers
bun run plan -- --stage prod       # dry-run production plan
bun run deploy -- --stage prod     # deploy production
```

To mint a scoped Cloudflare CI token and push `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` to GitHub Actions for [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):

```sh
bun alchemy deploy --config stacks/github.ts --profile admin
```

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
