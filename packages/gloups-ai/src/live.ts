import type { LanguageModelClient } from '@alchemy.run/cloudflare/AI/LanguageModel';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';

import { onDemand } from './on-demand.ts';
import { aiProvider } from './provider.ts';

export type { AiLayer } from './on-demand.ts';

/** Read as the Layer is built, so a deploy finds these settings and binds them to its Worker. */
const anthropic = Config.all({
  apiKey: Config.Redacted('ANTHROPIC_API_KEY').pipe(Config.withDefault(Redacted.make(''))),
  apiUrl: Config.String('ANTHROPIC_API_URL').pipe(Config.withDefault('https://api.anthropic.com')),
  models: Config.all({
    photos: Config.String('ANTHROPIC_PHOTO_MODEL').pipe(Config.withDefault('claude-sonnet-5-5')),
    words: Config.String('ANTHROPIC_MODEL').pipe(Config.withDefault('claude-haiku-5-5')),
  }),
});

/** Claude's client is loaded only where Claude answers. */
const claude = Effect.map(anthropic, (settings) =>
  onDemand(() =>
    Promise.all([import('./ports.ts'), import('./engine/anthropic.ts')]).then(([{ ports }, { anthropicLayer }]) =>
      Layer.provide(ports, anthropicLayer(settings)),
    ),
  ),
);

const gemma = (client: LanguageModelClient) =>
  onDemand(() =>
    Promise.all([import('./ports.ts'), import('./engine/workers-ai.ts')]).then(([{ ports }, { workersAiLayer }]) =>
      Layer.provide(ports, workersAiLayer(client)),
    ),
  );

/**
 * The model behind every port: Gemma, or Claude when `GLOUPS_AI_PROVIDER` says
 * so. `workersAi` is asked for only by the first, as nothing imitates that
 * binding: a local Worker that has it asks the real account. Claude without a
 * key ends each call in `ai_credential_invalid`, and none leaves.
 */
export const aiLive = <R>(workersAi: Effect.Effect<LanguageModelClient, Config.ConfigError, R>) =>
  Effect.flatMap(aiProvider, (provider) => (provider === 'anthropic' ? claude : Effect.map(workersAi, gemma))).pipe(
    Layer.unwrap,
  );
