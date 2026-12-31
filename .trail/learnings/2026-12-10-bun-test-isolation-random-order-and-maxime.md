---
title: "Bun test isolation and random order in CI"
author: Maxime
date: 2026-12-10
branch: test/random-order
cost: { minutes: 1, tokens: 1543 }
id: l-235206ba
scope: repo
status: active
src: agent
touches:
  - ".github/workflows/ci.yml"
---

## Decided

- Bun suites run with `--parallel --randomize`, not `--isolate --randomize`: in Bun 1.4.4 and 1.4.5, adding `--randomize` silently turns `--isolate` off (four files reading a global the others set fail 3 of 4, exactly as with no flag). `--parallel` workers still give each file a fresh global and module registry, and keep it under `--randomize`.

## Tried and ruled out

- Per-job filtered installs (`bun install --filter @gloups/server`): still 1065 of 1383 packages and no `node_modules/.bin`, so Nx is missing.
- Pinning Node to the runner image's version: the image moves weekly (26.13.1, then 26.14.0, rolled out gradually), so jobs on the new image downloaded anyway.

## Watch out

- A stacked PR can't read its base PR's Actions caches; only main seeds them, so each new PR in a stack starts cold.
