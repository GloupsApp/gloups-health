# Gloups

Gloups is a wellness companion for iOS and Android. Choose a wellness focus
and record daily check-ins. The API manages account access and storage.

| Package         | What it contains                                        | Start here                                        |
| --------------- | ------------------------------------------------------- | ------------------------------------------------- |
| `gloups-server` | NestJS API and PostgreSQL migrations                    | [API architecture](docs/api-architecture.md)      |
| `gloups-mobile` | Expo Router app and native Storybook                    | [Mobile setup](packages/gloups-mobile/README.md)  |
| `gloups-docs`   | Blume landing page for gloups.app                       | [Landing page](#landing-page)                     |
| `gloups-shared` | HTTP contracts, generated SDK, and mobile observability | [Shared package](packages/AGENTS.md)              |
| `gloups-ui`     | Shared Expo UI components and theme                     | [UI guide](packages/gloups-ui/README.md)          |
| `gloups-e2e`    | API and native acceptance suites                        | [Acceptance guide](packages/gloups-e2e/AGENTS.md) |
| `gloups-front`  | Web frontend placeholder                                | [Package directory](packages/gloups-front/)       |
| `gloups-cli`    | CLI placeholder                                         | [Package directory](packages/gloups-cli/)         |

Nx projects live directly under `packages/`. Run `bun run nx show projects`
to list them or `bun run nx graph` to see their dependencies. The root Bun
scripts invoke the same targets. Agents start with [AGENTS.md](AGENTS.md).

## Run locally

Install Docker and the versions of Bun and Node in
[`.bun-version`](.bun-version) and [`packages/gloups-server/.node-version`](packages/gloups-server/.node-version).
Copy the [API example](packages/gloups-server/.env.example) and
[mobile example](packages/gloups-mobile/.env.example) to `.env.local` in
their respective packages. Replace the API placeholders with local values.
Use the same password in `POSTGRES_PASSWORD` and `DATABASE_URL`.
If you are testing email flows, set `EMAIL_DELIVERY_URL` and
`EMAIL_DELIVERY_TOKEN` for your test inbox.

From the repository root, install dependencies and start PostgreSQL.

```sh
bun install --frozen-lockfile
docker compose -p gloups-glo5 --env-file packages/gloups-server/.env.local -f packages/gloups-server/compose.local.yaml up -d --wait
bun run api:build
bun run api:db:migrate
```

Run each process in its own terminal.

```sh
bun run api:start
bun run mobile:dev
```

The API listens on port 4345, PostgreSQL on 25445, and Metro on 8085.
Install the app using the
[mobile development steps](packages/gloups-mobile/README.md#run-the-app).

For real provider sign-in on test devices, follow the
[Apple and Google setup](docs/api-operations.md#apple-google-and-linked-methods-glo-6).

## Landing page

```sh
bun run docs:dev
bun run docs:build
bun run docs:preview
```

Blume renders the custom Astro landing page to `packages/gloups-docs/dist/`. After CI
passes on `main`, GitHub Actions publishes to the `gloups-landing`
Cloudflare Pages project. The `landing-production` environment provides
`CLOUDFLARE_ACCOUNT_ID` and a `CLOUDFLARE_PAGES_API_TOKEN` with Pages Write access.
See the [Blume workspace guide](packages/gloups-docs/AGENTS.md) and
[deployment job](.github/workflows/ci.yml).

## Verify

Run `bun run check` for formatting, lint, and framework rules. Run
`bun run typecheck` for compiler checks. Choose the remaining checks
according to the change.

| Change                            | Checks                                                        |
| --------------------------------- | ------------------------------------------------------------- |
| API build or Nest wiring          | `bun run api:build`, `bun run test:cqrs`                      |
| Admission or HTTP setup           | `bun run test:admission`, `bun run test:http`                 |
| API behavior or migrations        | `bun run test:api` with Docker                                |
| Contracts or generated SDK        | `bun run contracts:check`                                     |
| Mobile behavior or release config | `bun run test:mobile:unit`, `bun run mobile:build`            |
| UI or Storybook                   | `bun run ui:test:web`, `bun run storybook:build`              |
| Landing page                      | `bun run docs:build`                                          |
| Markdown                          | `bun run format:check`, local link review, `git diff --check` |

The [CI workflow](.github/workflows/ci.yml) lists all checks. For test
prerequisites, see the [acceptance guide](packages/gloups-e2e/AGENTS.md).

The Prose lint job reports advisory `write-good` findings on changed
Markdown and MDX lines in pull requests. To check a file locally, install
[Vale 3.26.0](https://github.com/vale-cli/vale/releases/tag/v3.26.0) and run
these commands from the repository root.

```sh
vale --no-global sync
vale --no-global README.md
```

## Operate the project

- Configure providers, deploy the API, or roll back an image using the
  [API runbook](docs/api-operations.md).
- Investigate requests, mobile operations, crashes, and alerts in the
  [observability runbook](docs/observability.md).
- Connect to production telemetry using [private Grafana](docs/grafana.md)
  or look up anonymous events in [PostHog](docs/posthog.md).
- Update pinned versions and security overrides using the
  [dependency maintenance guide](docs/dependency-maintenance.md).
