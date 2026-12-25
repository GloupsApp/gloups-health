# Gloups

Gloups is a wellness companion for iOS and Android.

| Package            | Workspace           | Contents                                                     |
| ------------------ | ------------------- | ------------------------------------------------------------ |
| `gloups-server`    | `@gloups/server`    | Effect API on Cloudflare Workers, Durable Objects, D1 and R2 |
| `gloups-web`       | `@gloups/web`       | Native Effect UI web app at `my.gloups.app`                  |
| `gloups-mobile`    | `@gloups/mobile`    | Expo app for iOS and Android, on Effect UI                   |
| `gloups-front`     | `@gloups/front`     | Astro landing page at `gloups.app`                           |
| `gloups-contracts` | `@gloups/contracts` | What crosses a wire beside the model: `EdgeApi`, app events  |
| `gloups-domain`    | `@gloups/domain`    | Business rules, as an `@alchemy.run/domain` model            |
| `gloups-client`    | `@gloups/client`    | What the apps share to read and write the model, offline too |
| `gloups-ai`        | `@gloups/ai`        | Model calls                                                  |
| `gloups-ui`        | `@gloups/ui`        | Theme tokens and the web Tailwind theme                      |

Nx projects live under `packages/`. Run `bun run nx show projects` to list
them or `bun run nx graph` to see their dependencies. See [AGENTS.md](AGENTS.md)
for repository conventions.

See [Run the API locally](packages/gloups-server/README.md) for the server setup,
and [Gloups on the phone](packages/gloups-mobile/README.md) for the app.
The [security audit of 2026-11-08](docs/security-audit-2026-11-08.md) is
archived: it reviewed a revision before the move to Cloudflare Workers.

## Deploy with Alchemy

Production infrastructure is declared in [`alchemy.run.ts`](alchemy.run.ts) and
deploys `gloups-server` (`api.gloups.app`), `gloups-web` (`my.gloups.app`), and
`gloups-front` (`gloups.app`) to Cloudflare Workers. Durable Objects, D1
databases and R2 buckets keep the data in the EU jurisdiction. Telemetry goes to
Cloudflare Analytics Engine and Axiom.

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

The Deploy workflow previews a plan too, with the credentials a deploy uses. Run it
with the action `plan`:

```sh
gh workflow run deploy.yml -f stage=prod -f action=plan
```

To go back to an older version, deploy it again from a tag:

```sh
gh workflow run deploy.yml --ref <tag> -f stage=prod
```

Rollback in the Cloudflare dashboard is quicker, but it
[refuses a version](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)
from before a Durable Object class was added or removed. For the API, that is any
version without `CallCounter`.

To mint a scoped Cloudflare CI token and push `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` to GitHub Actions for [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):

```sh
bun alchemy deploy --config stacks/github.ts --profile admin
```

## Release the app

The [Release app](.github/workflows/release-app.yml) workflow builds the app on EAS
and hands it to the testers: TestFlight's internal group on iOS, and a draft of the
internal track on Google Play, to publish in the Play Console. It never submits to
review.

```sh
gh workflow run release-app.yml -f platform=ios   # or android, or both
```

It releases `main`, or the branch given with `--ref`. Until Gloups has moved to the
new server, read [the runbook](docs/cutover.md#until-step-8-a-fault-in-the-old-server)
first. It needs the secrets `EXPO_TOKEN`, an access token of the Expo account,
`GOOGLE_PLAY_KEY`, the JSON key of the Google Play service account, and
`SENTRY_AUTH_TOKEN`, which sends what makes a crash readable.

## Install and verify

Use the versions of Bun and Node pinned in the [CI workflow](.github/workflows/ci.yml),
and install [hk](https://hk.jdx.dev) 2.15 or newer (`brew install hk`). Git hooks
run it from [`hk.pkl`](hk.pkl):

- pre-commit formats and lints the staged files, fixing what it can;
- commit-msg checks the message with commitlint;
- pre-push runs the commands of the CI `checks` job.

```sh
bun install --frozen-lockfile
bun run check
bun run typecheck
bun run contracts:check
bun run ui:test:web
```

## CI

The [CI workflow](.github/workflows/ci.yml) runs its jobs in parallel. With
the repository variable `CI_SELECTION` set to `on`, a pull request runs only
the jobs whose packages its diff can reach: the packages it changes, and every
package that depends on them through `workspace:` dependencies. The checks and
typecheck jobs run on every non-empty diff, and typecheck always covers the
root project, since `alchemy.run.ts` imports the server.

The root [`project.json`](project.json) makes the files at the root an Nx
project, `@gloups/root`, so Nx typechecks and caches them like a package. Its
typecheck lists its inputs: the root TypeScript files and tsconfigs,
`scripts/`, `stacks/`, and the server with what the server depends on. When a
root tsconfig starts to include another directory, add it there too. Root `package.json` scripts stay out of Nx
(`includedScripts`), since several of them run Nx themselves.

These run everything:

- a change outside a workspace package, such as `bun.lock`, the root
  `package.json`, `nx.json`, a `tsconfig*.json`, `vite.config.ts`,
  `alchemy.run.ts`, `.github/` or `scripts/`;
- every run on `main` and in the merge queue.

Selection stays off until a merge queue guards `main`, so that every check
runs before a merge.

The checks, typecheck and mobile-bundle jobs share Nx results through
[`scripts/nx-cache.ts`](scripts/nx-cache.ts): a pull request reuses the result
of every lint, typecheck, build and bundle task whose inputs match the latest
run on `main`. Tests never come from the cache. `main` and the merge queue
start with no results and run every task. A task reruns when any of its inputs
in [`nx.json`](nx.json) changes, so a task that reads a file outside its
package must list that file there.

The Vite+ linter runs per package, as each package's `lint-vp` task, so a pull
request lints only the packages its diff reaches. The root project lints every
file outside the packages that lint themselves (see
[`project.json`](project.json)), so a folder without its own `lint-vp`, such as
a new package, is still linted.

Every test suite runs its files in random order, each with its own module
registry, so a test that leans on what another left behind fails. A failed run
prints its seed; pass `--seed=<n>` to rerun it in the same order (Vitest takes
`--sequence.seed=<n>`). The Bun suites isolate files with `--parallel`, because
Bun 1.4.4 and 1.4.5 drop `--isolate` without a word when `--randomize` is also
set.

The worker job runs the tests that start Workers on a local workerd:
`bun run nx run @gloups/server:test:worker`, and the same target of
`@gloups/domain` and `@gloups/client`, on a second runner. They need no
database and no Cloudflare account, and the other jobs leave them out. The
[deploy workflow](.github/workflows/deploy.yml) runs the server's
`test/worker/worker.test.ts` again on each pull request, against its preview.

The import job moves the old database's rows into the new stores as
[the cutover guide](docs/cutover.md) does, with
`bun run nx run @gloups/server:test:import`. Its tests start a PostgreSQL
container, so they need Docker.
