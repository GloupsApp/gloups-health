---
title: "Bun test isolation, random order and sharding in CI"
author: Maxime
date: 2026-12-10
branch: test/random-order
cost: { minutes: 1, tokens: 1543 }
id: l-235206ba
scope: repo
status: active
src: agent
touches:
  - packages/gloups-server/scripts/test-e2e.ts
  - scripts/shard-proof.ts
  - packages/gloups-server/test/test-api.ts
  - ".github/workflows/ci.yml"
---

## Decided

- Bun suites run with `--parallel --randomize`, not `--isolate --randomize`: in Bun 1.4.4 and 1.4.5, adding `--randomize` silently turns `--isolate` off (four files reading a global the others set fail 3 of 4, exactly as with no flag). `--parallel` workers still give each file a fresh global and module registry, and keep it under `--randomize`.
- The server e2e suite runs as three CI shards, each with its own Postgres, and inside a shard one worker per core on its own copy of the database (`CREATE DATABASE <name>_<n> TEMPLATE <name>`, named by `BUN_TEST_WORKER_ID`). On 2 vCPU, isolation costs about 12 s (19 s plain, 31 s `--isolate`, 26 s with 2 workers); shards win it back (job 57 s before, 40–48 s with three).
- Shards split by the committed `packages/gloups-server/test/timings.json`, not by times restored from the Actions cache: two shard jobs could restore different cache states (main saving in between) and split differently, leaving files unrun. Main records times as artifacts; `bun scripts/e2e-timings.ts` refreshes the file.
- `scripts/shard-proof.ts` recomputes Bun's split (Timings.rs `partition`: path-sorted, contiguous runs of about equal time, unknown files cost the median) and checks the shard's junit `file=` attributes, so each job proves its part without a join job.

## Tried and ruled out

- `bun test` for the mobile Jest suite: 37 of 47 files fail to load (33 on React Native's Flow syntax, `Unexpected typeof`; 3 need jest-expo's `expo` global). Jest stays until that has a transform.
- Per-job filtered installs (`bun install --filter @gloups/server`): still 1065 of 1383 packages and no `node_modules/.bin`, so Nx is missing.
- Pinning Node to the runner image's version: the image moves weekly (26.13.1, then 26.14.0, rolled out gradually), so jobs on the new image downloaded anyway.

## Watch out

- babel-jest keys every transform on `process.version`; the Jest cache key carries the Node version, or a Node bump leaves a cache that never hits and is never replaced.
- A stacked PR can't read its base PR's Actions caches; only main seeds them, so each new PR in a stack starts cold.
- In the mobile tests, `jest.requireMock` of a module that `moduleNameMapper` maps to a fake returns a second instance, not the one the code under test imports.
