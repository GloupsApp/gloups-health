# Gloups

Gloups is a private Bun and TypeScript monorepo. Nx projects live directly under
`packages/`. Work from the repository root unless a command names another
directory.

## Work and verify

- Use the Bun version in [`.bun-version`](.bun-version) and the Node version in
  the [CI workflow](.github/workflows/ci.yml). Install with
  `bun install --frozen-lockfile`.
- For code changes, run `bun run check`, `bun run typecheck`, and the checks for
  the affected packages. Each package's guide describes its own; the CI workflow
  lists them all. Fix lint findings in authored code without inline
  suppressions. For Markdown-only changes, run `bun run format:check`, verify
  local links, and run `git diff --check`.
- Pin dependency versions exactly and declare internal dependencies as
  `workspace:*`. Commit `bun.lock` with dependency changes.
- Define Nx target defaults in [`nx.json`](nx.json) and package targets in
  `project.json`. Declare build dependencies and cache outputs there. Keep
  tests uncached.
- Until 2026-12-24, when you fix a failing test, add a row to the
  [test failure log](docs/test-failure-log.md): did it catch a regression, or
  only detect a change?
- Use public workspace exports.
- Put mobile copy in `packages/gloups-mobile/src/i18n/locales`, in English and
  French. English is the default language.
- Put a rule about food, weight, plans or the coach in
  [`@gloups/domain`](packages/gloups-domain/README.md), which the server and the
  phone both run. Its events are kept for ever: add fields as optional, and never
  rename or remove one.
- Use synthetic accounts and fixtures. Keep secrets, signing material, and
  personal health data out of source, logs, and test artifacts. Follow
  [`.gitignore`](.gitignore) for local configuration and generated output.
- Do not name competitors, or other companies' products used as inspiration, in
  source, docs, commits, or pull requests. Describe the approach itself.
- Production infrastructure is declared in [`alchemy.run.ts`](alchemy.run.ts)
  with Alchemy and deploys to Cloudflare Workers, with the health journal in
  Durable Objects, accounts and the catalogue in D1, and photos in R2, all in the
  EU jurisdiction. Never rename what holds people's data: under another name it
  starts empty.
- Traces, logs, and metrics go to Axiom through one allowlist, as the
  [API guide](packages/gloups-server/README.md#observe-the-api) describes, and
  the app's crashes to Sentry, rebuilt from a few checked fields. Add to either
  only what can never hold personal data. Do not add PostHog. Keep every field of
  a mobile event a closed list or a bounded number.
- Update the [privacy page](packages/gloups-front/src/data/privacy.ts) in the
  same pull request as any new provider, data type, or retention period.

Report the checks you ran and any missing prerequisites. The
[CI workflow](.github/workflows/ci.yml) lists the full gate.

## Read the sources, not memory

Effect 4 with Effect UI, Alchemy 2 with its domain framework, Distilled, Better
Auth, Astro, and the Health and subscription clients move faster than any
training data. `bun run references` clones each one's source, at the version
this workspace installs, into `.local/references/<name>` (ignored by Git, Nx and
the linters). Read the code, tests and docs there before using an API, and rerun
the command after an upgrade. The published source in `node_modules` decides
what exists; the
[API guide](packages/gloups-server/README.md#find-effect-source-and-examples)
says where to look first. Effect also ships agent docs in
`.local/references/effect/ai-docs` (including Effect UI in
`.local/references/effect/ai-docs/src/90_ui`).
Add a framework to [`scripts/references.ts`](scripts/references.ts) when agents
start to lean on it.

## Maintain this guide

Keep agent instructions here. Put setup steps, design rationale, and historical
evidence in human docs. Keep [`CLAUDE.md`](CLAUDE.md) as `@AGENTS.md` so both
clients share the root instructions.
