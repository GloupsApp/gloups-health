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
import { MacroWriterLive } from './macros/writer.ts';
import { MealReaderLive } from './meals/reader.ts';
import { PlanWriterLive } from './plans/writer.ts';
import { TipWriterLive } from './tips/writer.ts';

/** Every port of the model, whoever answers: the provider (`AiLive`) or a script (`AiScripted`). */
export type AiLayer = Layer.Layer<
  CoachVoice | MacroWriter | MealReader | PlanWriter | TipWriter,
  Config.ConfigError,
  EstimateCache | HttpClient.HttpClient | SpendLedger
>;

/** Read as the Layer is built, so a deploy finds these settings and binds them to its Worker. */
const provider = Config.all({
  apiKey: Config.Redacted('ANTHROPIC_API_KEY').pipe(Config.withDefault(Redacted.make(''))),
  apiUrl: Config.String('ANTHROPIC_API_URL').pipe(Config.withDefault('https://api.anthropic.com')),
  models: Config.all({
    photos: Config.String('ANTHROPIC_PHOTO_MODEL').pipe(Config.withDefault('claude-sonnet-5-5')),
    words: Config.String('ANTHROPIC_MODEL').pipe(Config.withDefault('claude-haiku-5-5')),
  }),
});

/** The model behind every port. Without a key, each call ends in `ai_credential_invalid` and none leaves. */
export const AiLive: AiLayer = Layer.mergeAll(
  CoachVoiceLive,
  MacroWriterLive,
  MealReaderLive,
  PlanWriterLive,
  TipWriterLive,
).pipe(Layer.provide(provider.pipe(Effect.map(anthropicLayer), Layer.unwrap)));
