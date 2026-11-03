# Gloups

Gloups is a wellness companion for iOS and Android. Choose a wellness focus
and record daily check-ins. The API manages account access and storage.

| Workspace     | What it runs                                                | Start here                               |
| ------------- | ----------------------------------------------------------- | ---------------------------------------- |
| `apps/api`    | NestJS and PostgreSQL for identity, accounts, and Companion | [Architecture](docs/api-architecture.md) |
| `apps/mobile` | Expo Router app and native Storybook                        | [Mobile setup](apps/mobile/README.md)    |
| `apps/docs`   | Blume landing page for gloups.app                           | [Landing page](#landing-page)            |
| `apps/web`    | Placeholder for the future interactive dashboard            | [Workspace](apps/web/)                   |

Shared workspaces provide [HTTP contracts](packages/contracts/AGENTS.md),
[UI components](packages/ui/README.md),
[observability](packages/observability/README.md),
[TypeScript presets](packages/typescript-config/README.md), and
[lint profiles](packages/ultracite-config/README.md). Agents start with
[AGENTS.md](AGENTS.md).

## Run locally

Install Docker and the versions of Bun and Node in
[`.bun-version`](.bun-version) and [`apps/api/.node-version`](apps/api/.node-version).
From the repository root, install dependencies, create the local environment,
and start PostgreSQL. Skip `bun run local:setup` if both workspaces already have
`.env.local` files.

```sh
bun install --frozen-lockfile
bun run local:setup
docker compose -p gloups-glo5 --env-file apps/api/.env.local -f apps/api/compose.local.yaml up -d --wait
bun run api:build
bun run api:db:migrate
```

The setup command refuses to overwrite existing files. See the
[API example](apps/api/.env.example) and [mobile example](apps/mobile/.env.example)
for available settings.

Run each process in its own terminal.

```sh
bun run api:start
bun run api:mail-sink
bun run mobile:dev
```

The API listens on port 4345, PostgreSQL on 25445, the synthetic inbox on 4346,
and Metro on 8085. Install the app using the
[mobile development steps](apps/mobile/README.md#run-the-app).

Register with an `@example.test` address. Read
`http://127.0.0.1:4346/messages` with the API environment's
`EMAIL_DELIVERY_TOKEN` as a bearer token. Open the verification link, then
sign in. The inbox keeps messages in memory and sends no external email.
For real provider sign-in on test devices, follow the
[Apple and Google setup](docs/api-operations.md#apple-google-and-linked-methods-glo-6).

## Landing page

```sh
bun run docs:dev
bun run docs:build
bun run docs:preview
```

Blume renders the custom Astro landing page to `apps/docs/dist/`. After CI
passes on `main`, GitHub Actions publishes to the `gloups-landing`
Cloudflare Pages project. The `landing-production` environment provides
`CLOUDFLARE_ACCOUNT_ID` and a `CLOUDFLARE_PAGES_API_TOKEN` with Pages Write access.
See the [Blume workspace guide](apps/docs/AGENTS.md) and
[deployment job](.github/workflows/ci.yml).

## Verify

Run `bun run check` for formatting, lint, and framework rules. Run
`bun run typecheck` for compiler checks. Choose the remaining checks
according to the change.

| Change                            | Checks                                                               |
| --------------------------------- | -------------------------------------------------------------------- |
| API boundaries or Nest wiring     | `bun run check:boundaries`, `bun run api:build`, `bun run test:cqrs` |
| Admission or HTTP setup           | `bun run test:admission`, `bun run test:http`                        |
| API behavior or migrations        | `bun run test:api` with Docker                                       |
| Contracts or generated SDK        | `bun run contracts:check`                                            |
| Mobile behavior or release config | `bun run test:mobile:unit`, `bun run mobile:build`                   |
| UI or Storybook                   | `bun run ui:test:web`, `bun run storybook:build`                     |
| Landing page                      | `bun run docs:build`                                                 |
| Markdown                          | `bun run format:check`, local link review, `git diff --check`        |

The [CI workflow](.github/workflows/ci.yml) lists all checks. For test
prerequisites, see the [acceptance guide](e2e/AGENTS.md).

## Operate the project

- Configure providers, deploy the API, or roll back an image using the
  [API runbook](docs/api-operations.md).
- Investigate requests, mobile operations, crashes, and alerts in the
  [observability runbook](docs/observability.md).
- Connect to production telemetry using [Grafana MCP](docs/grafana-mcp.md)
  or look up anonymous events in [PostHog](docs/posthog.md).
- Update pinned versions and security overrides using the
  [dependency maintenance guide](docs/dependency-maintenance.md).
