import { AnthropicClient } from '@effect/ai-anthropic';
import { SpendLedger } from '@gloups/domain/Ai/SpendLedger';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';

import { Models } from './models.ts';
import type { Engine } from './rounds.ts';

/**
 * What a port's Layer keeps to make its calls through, and nothing else of
 * where it was built: the span around it would take every later call into its
 * own trace, away from who asked.
 */
export const capturedEngine = Effect.context<Engine>().pipe(
  Effect.map(Context.pick(AnthropicClient.AnthropicClient, Models, SpendLedger)),
);
