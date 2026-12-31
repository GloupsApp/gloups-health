---
title: Anthropic low-credit errors arrive as HTTP 400 and Haiku/Sonnet split fits Gloups
author: Maxime
date: 2026-12-31
branch: t3/5b2a0144
id: l-06bf01b8
scope: repo
status: active
src: agent
touches:
  - packages/gloups-ai/src/engine/failure.ts
  - packages/gloups-ai/src/live.ts
  - ".github/workflows/deploy.yml"
---

## Decided

- Run production and staging on `GLOUPS_AI_PROVIDER=anthropic` in `.github/workflows/deploy.yml`, keeping `packages/gloups-ai/src/live.ts` defaults: `claude-haiku-5-5` for words (typed meals, coach, kitchen) and `claude-sonnet-5-5` for photos.
- In `packages/gloups-ai/src/engine/failure.ts`, map Anthropic `InvalidRequestError` (HTTP 400) whose description includes `credit balance is too low`, `QuotaExhaustedError` (HTTP 402), and SSE `billing_error` to `ai_used_up`.

## Tried and ruled out

- `claude-sonnet-5-5` for typed meals: 3/20 `ai_unreadable` failures and 11x cost ($0.2308 vs $0.0206 for 20 cases); `claude-haiku-5-5` scored 20/20 (15.2% kcal MAPE, $1.03/1k).
- `claude-haiku-5-5` for photos: 2.5x slower (14.6s vs 5.96s p50) and worse portion accuracy (67.4% kcal MAPE, +67.9% mass bias vs 56.8% kcal MAPE, +35.2% mass bias for `claude-sonnet-5-5` at 30/30).
- Mapping only HTTP 402 for exhausted credits: Anthropic returns HTTP 400 `invalid_request_error` ("Your credit balance is too low...") when monthly credits hit zero, which `@effect/ai-anthropic` surfaces as `InvalidRequestError`.

## In the code

- `packages/gloups-ai/src/engine/failure.ts` (`failureOf`, `failureOfEvent`)
- `packages/gloups-ai/test/engine/rounds.test.ts`, `packages/gloups-ai/test/provider-stub.ts`
- `.github/workflows/deploy.yml` (`GLOUPS_AI_PROVIDER: anthropic`)
