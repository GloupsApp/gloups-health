---
title: Strip Gemma 4 empty-thought markers without waiting for a closing tag
author: Maxime
date: 2026-12-25
branch: t3/5b2a0144
cost: { minutes: 1039, tokens: 11084167 }
id: l-ee203b97
scope: repo
status: active
src: agent
touches:
  - packages/gloups-ai/src/engine/leaked-calls.ts
  - packages/gloups-ai/src/engine/workers-ai.ts
  - packages/gloups-ai/src/meals/food-table.ts
  - packages/gloups-ai/src/meals/reader.ts
  - packages/gloups-ai/test/engine/workers-ai.test.ts
  - packages/gloups-ai/test/meals/food-table.test.ts
  - packages/gloups-mobile/src/session/services/policy-notice.ts
  - docs/test-failure-log.md
  - packages/gloups-mobile/test/plans/batch-page.test.ts
  - ".github/dependabot.yml"
---

## Decided

- In `packages/gloups-ai/src/engine/leaked-calls.ts` (`repaired`, called from `packages/gloups-ai/src/engine/workers-ai.ts`), strip leading `<|channel>`, `<channel|>`, `thought\r\n`, and `thought\n` markers (plus any immediate line breaks after a stripped marker) at the start of every Gemma 4 round, even when `tools` is empty.
- Even with `chat_template_kwargs: { enable_thinking: false }`, Cloudflare Workers AI's Gemma 4 (`@cf/google/gemma-4-26b-a4b-it`) frequently leaks `thought\n<channel|>`, `<channel|>`, or bare `thought\n` at the start of post-tool rounds (for example right after `show_plate` returns).

## Tried and ruled out

- Waiting for a closing `<channel|>` tag after seeing `thought\n`: Workers AI sometimes strips `<channel|>` while leaving bare `thought\n` ahead of the real reply (`"thought\nSince you're looking..."`), so buffering until `<channel|>` would swallow the whole answer.
- Relying on `enable_thinking: false` alone: suppresses chain-of-thought content, not the empty channel/thought opening tokens after tool results.

## In the code

- `packages/gloups-ai/src/engine/leaked-calls.ts` (`stripOpening`, `repaired`)
- `packages/gloups-ai/src/engine/workers-ai.ts` (`mended`)
- `packages/gloups-ai/test/engine/workers-ai.test.ts`
