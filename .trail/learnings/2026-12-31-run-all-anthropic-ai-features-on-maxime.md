---
title: Run all Anthropic AI features on Haiku 5.5 medium and map low-credit HTTP 400 to ai_used_up
author: Maxime
date: 2026-12-31
branch: rebuild/pl-11-privacy
id: l-c5de1853
scope: repo
status: active
replaces: l-06bf01b8
src: agent
touches:
  - packages/gloups-ai/src/live.ts
  - packages/gloups-ai/src/engine/failure.ts
  - packages/gloups-ai/src/meals/reader.ts
  - packages/gloups-ai/src/coach/voice.ts
  - packages/gloups-ai/src/plans/writer.ts
  - packages/gloups-ai/src/tips/writer.ts
  - packages/gloups-ai/src/macros/writer.ts
  - ".github/workflows/deploy.yml"
---

## Decided

- Run all production and staging AI features (words and photos) on `claude-haiku-5-5` with `effort: 'medium'` in `packages/gloups-ai/src/live.ts`, `meals/reader.ts`, `coach/voice.ts`, `plans/writer.ts`, `tips/writer.ts`, and `macros/writer.ts`, under `GLOUPS_AI_PROVIDER=anthropic` in `.github/workflows/deploy.yml`.
- Keep `ANTHROPIC_PHOTO_MODEL` configurable via env var (defaulting to `claude-haiku-5-5`) and keep `claude-sonnet-5-6` priced in `packages/gloups-ai/src/engine/meter.ts` so a photo model override remains metered if ever enabled.
- In `packages/gloups-ai/src/engine/failure.ts`, map Anthropic `InvalidRequestError` (HTTP 400) whose description includes `credit balance is too low`, `QuotaExhaustedError` (HTTP 402), and SSE `billing_error` to `ai_used_up`.

## Tried and ruled out

- `claude-sonnet-5-5` (`medium`) for photos: 56.8% kcal MAPE, 5.96s p50, but $18.93/1k photos (~8x Haiku 5.5 medium at $2.38/1k), not worth the credit burn within the $200/month promo credit.
- `claude-sonnet-5-6` (`low`) for photos: 30/30, 56.2% kcal MAPE, 50.9% mass MAPE (+46.8% bias), 8.2s p50, $22.47/1k photos (~9.4x Haiku 5.5 medium) — still ~10x cost for ~11pp kcal MAPE difference on Nutrition5k.
- `claude-sonnet-5-5` (`low`) for typed meals: 3/20 `ai_unreadable` failures and 11x cost ($11.54/1k vs $1.17/1k for `claude-haiku-5-5` `medium` at 20/20, 15.4% kcal MAPE, 8.7s p50).
- Mapping only HTTP 402 for exhausted credits: Anthropic returns HTTP 400 `invalid_request_error` ("Your credit balance is too low...") when credits hit zero, surfaced by `@effect/ai-anthropic` as `InvalidRequestError`.

## In the code

- `packages/gloups-ai/src/live.ts` (`ANTHROPIC_PHOTO_MODEL` default `claude-haiku-5-5`)
- `packages/gloups-ai/src/meals/reader.ts`, `coach/voice.ts`, `plans/writer.ts`, `tips/writer.ts`, `macros/writer.ts` (`effort: 'medium'`)
- `packages/gloups-ai/src/engine/meter.ts` (`PRICES`), `failure.ts` (`failureOf`, `failureOfEvent`)
- `packages/gloups-front/src/data/privacy.ts` (names Claude Haiku 5.5 for all features)
