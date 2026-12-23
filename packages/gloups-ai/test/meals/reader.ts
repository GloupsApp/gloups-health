/** The reader of meals, asking a scripted provider, with a cache kept as text like the server's. */
import { EstimateCache } from '@gloups/domain/Ai/EstimateCache';
import { Estimated } from '@gloups/domain/Ai/Estimation';
import { MealReader } from '@gloups/domain/Ai/MealReader';
import { Context, Effect, Layer, Schema } from 'effect';

import { MealReaderLive } from '../../src/meals/reader.ts';
import { engine } from '../engine/engine.ts';
import type { Reply } from '../provider-stub.ts';

const Kept = Schema.fromJsonString(Estimated);

export const reader = Effect.fnUntraced(function* (replies: readonly Reply[]) {
  const { layer, ...stub } = yield* engine(replies);
  const kept = new Map<string, string>();
  const cache = Layer.succeed(EstimateCache, {
    read: (key) => Effect.option(Schema.decodeUnknownEffect(Kept)(kept.get(key))),
    write: (key, value) =>
      Schema.encodeEffect(Kept)(value).pipe(
        Effect.orDie,
        Effect.map((text) => void kept.set(key, text)),
      ),
  });
  const context = yield* Layer.build(MealReaderLive.pipe(Layer.provide(Layer.merge(layer, cache))));
  return { ...stub, kept, meals: Context.get(context, MealReader) };
});
