import type { LanguageModelClient } from '@alchemy.run/cloudflare/AI/LanguageModel';
import type { CoachVoice } from '@gloups/domain/Ai/CoachVoice';
import type { EstimateCache } from '@gloups/domain/Ai/EstimateCache';
import type { MacroWriter } from '@gloups/domain/Ai/MacroWriter';
import type { MealReader } from '@gloups/domain/Ai/MealReader';
import type { PlanWriter } from '@gloups/domain/Ai/PlanWriter';
import type { SpendLedger } from '@gloups/domain/Ai/SpendLedger';
import type { TipWriter } from '@gloups/domain/Ai/TipWriter';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';
import type { HttpClient } from 'effect/http';

import { CoachVoiceLive } from './coach/voice.ts';
import { anthropicLayer } from './engine/anthropic.ts';
import { workersAiLayer } from './engine/workers-ai.ts';
import { MacroWriterLive } from './macros/writer.ts';
import { MealReaderLive } from './meals/reader.ts';
import { PlanWriterLive } from './plans/writer.ts';
import { aiProvider } from './provider.ts';
import { TipWriterLive } from './tips/writer.ts';

/** Every port of the model, whoever answers: a model (`aiLive`) or a script (`AiScripted`). */
export type AiLayer = Layer.Layer<
  CoachVoice | MacroWriter | MealReader | PlanWriter | TipWriter,
  Config.ConfigError,
  EstimateCache | HttpClient.HttpClient | SpendLedger
>;

/** Read as the Layer is built, so a deploy finds these settings and binds them to its Worker. */
const anthropic = Config.all({
  apiKey: Config.Redacted('ANTHROPIC_API_KEY').pipe(Config.withDefault(Redacted.make(''))),
  apiUrl: Config.String('ANTHROPIC_API_URL').pipe(Config.withDefault('https://api.anthropic.com')),
  models: Config.all({
    photos: Config.String('ANTHROPIC_PHOTO_MODEL').pipe(Config.withDefault('claude-sonnet-5-5')),
    words: Config.String('ANTHROPIC_MODEL').pipe(Config.withDefault('claude-haiku-5-5')),
  }),
});

const ports = Layer.mergeAll(CoachVoiceLive, MacroWriterLive, MealReaderLive, PlanWriterLive, TipWriterLive);

/**
 * The model behind every port: Gemma, or Claude when `GLOUPS_AI_PROVIDER` says
 * so. `workersAi` is asked for only by the first, as nothing imitates that
 * binding: a local Worker that has it asks the real account. Claude without a
 * key ends each call in `ai_credential_invalid`, and none leaves.
 */
export const aiLive = <R>(workersAi: Effect.Effect<LanguageModelClient, Config.ConfigError, R>) =>
  ports.pipe(
    Layer.provide(
      Effect.flatMap(aiProvider, (provider) =>
        provider === 'anthropic' ? Effect.map(anthropic, anthropicLayer) : Effect.map(workersAi, workersAiLayer),
      ).pipe(Layer.unwrap),
    ),
  );
