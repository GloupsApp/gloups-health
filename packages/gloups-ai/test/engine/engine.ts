/** The engine, asking a scripted provider. */
import type { Caller } from '@gloups/domain/Ai/Caller';
import { type Spend, SpendLedger } from '@gloups/domain/Ai/SpendLedger';
import { PersonId } from '@gloups/domain/Person.id';
import { Effect, Layer, Redacted, type Scope } from 'effect';
import { FetchHttpClient } from 'effect/http';

import { anthropicLayer } from '../../src/engine/anthropic.ts';
import { provider, type Reply } from '../provider-stub.ts';

export const HAIKU = 'claude-haiku-5-5';
export const SONNET = 'claude-sonnet-5-5';
export const sam: Caller = { person: PersonId.make('sam'), language: 'fr' };

/** What a call is made through, the requests it made and the rows it wrote. */
export const engine = Effect.fnUntraced(function* (replies: readonly Reply[], ...[key]: [key?: string]) {
  const stub = yield* provider(...replies);
  const spent: Spend[] = [];
  const layer = anthropicLayer({
    apiKey: Redacted.make(key ?? 'synthetic-key'),
    apiUrl: stub.url,
    models: { photos: SONNET, words: HAIKU },
  }).pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.merge(Layer.succeed(SpendLedger, { record: (spend) => Effect.sync(() => void spent.push(spend)) })),
  );
  return { ...stub, layer, spent };
});

/** Runs a test, whose provider stops with it. */
export const scoped = <E>(test: Effect.Effect<void, E, Scope.Scope>): Promise<void> =>
  test.pipe(Effect.scoped, Effect.runPromise);
