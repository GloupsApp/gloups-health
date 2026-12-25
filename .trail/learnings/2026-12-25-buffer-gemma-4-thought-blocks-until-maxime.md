---
title: "Buffer Gemma 4 thought blocks until channel close, flushing on round end"
author: Maxime
date: 2026-12-25
branch: t3/5b2a0144
cost: { minutes: 1031, tokens: 11084167 }
id: l-5ab41190
scope: repo
status: active
replaces: l-ee203b97
src: agent
touches:
  - packages/gloups-ai/src/engine/leaked-calls.ts
  - packages/gloups-ai/src/engine/workers-ai.ts
  - packages/gloups-ai/test/engine/workers-ai.test.ts
  - packages/gloups-ai/src/meals/food-table.ts
  - packages/gloups-ai/src/meals/reader.ts
  - packages/gloups-ai/test/meals/food-table.test.ts
  - packages/gloups-mobile/src/session/services/policy-notice.ts
  - docs/test-failure-log.md
  - packages/gloups-mobile/test/plans/batch-page.test.ts
  - ".github/dependabot.yml"
---

## Decided

- In `packages/gloups-ai/src/engine/leaked-calls.ts` (`advanceOpening` + `repaired`), when a Gemma 4 round begins with `thought\n` (or `thought\r\n`, optionally preceded by `<|channel>`), enter a `thinking` buffer until `<channel|>` arrives:
  - When `<channel|>` arrives, drop everything before and including `<channel|>` (plus immediate line breaks) so leaked chain-of-thought never reaches the user.
  - When the round finishes without `<channel|>`, flush the buffered words as the reply so bare `thought\n` replies (where Workers AI stripped `<channel|>`) are never swallowed.
- Even with `chat_template_kwargs: { enable_thinking: false }`, Cloudflare Workers AI's Gemma 4 (`@cf/google/gemma-4-26b-a4b-it`) leaks all four forms on post-tool rounds: `thought\n<channel|>`, `<channel|>`, bare `thought\n`, and non-empty `thought\n<reasoning...><channel|>`.

## Tried and ruled out

- Stripping only the literal opening markers (`thought\n` and `<channel|>`): left leaked French reasoning text and a mid-reply `<channel|>` on live staging when Gemma emitted a non-empty thought block after `show_plate`.
- Always waiting forever for `<channel|>` without flushing on round end: would drop replies where Workers AI stripped `<channel|>` and left bare `thought\n` before the real answer.

## In the code

- `packages/gloups-ai/src/engine/leaked-calls.ts` (`advanceOpening`, `repaired`)
- `packages/gloups-ai/src/engine/workers-ai.ts` (`mended`)
- `packages/gloups-ai/test/engine/workers-ai.test.ts`
