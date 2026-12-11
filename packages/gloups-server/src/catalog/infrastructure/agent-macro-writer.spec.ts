import { describe, expect, it } from 'bun:test';
import { Effect, Fiber, Layer } from 'effect';
import { TestClock } from 'effect/testing';
import { Agent } from '../../ai/agent';
import { MacroWriter } from '../application/macro-writer';
import type { CatalogProduct } from '../domain/product';
import { macroWriterLayer } from './agent-macro-writer';

const silent = Layer.succeed(
  Agent,
  Agent.of({
    available: () => true,
    run: () => Effect.never,
    stream: () => Effect.never,
    converse: () => Effect.never,
  }),
);

describe('macroWriterLayer', () => {
  it('lets the product go without the line when the model does not answer', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const writer = yield* MacroWriter;
        const filling = yield* Effect.forkChild(writer.complete({ barcode: '1', name: 'Pain', brand: null, kcalPer100: 250, proteinPer100: 9, carbPer100: 45, fatPer100: 3, fiberPer100: 0, ingredients: null } as CatalogProduct, ['fiberG']));
        yield* TestClock.adjust('7 seconds');
        const early = filling.pollUnsafe();
        yield* TestClock.adjust('1 second');
        return { early, late: yield* Fiber.join(filling) };
      }).pipe(
        Effect.provide(Layer.merge(macroWriterLayer.pipe(Layer.provide(silent)), TestClock.layer())),
        Effect.map((seen) => {
          expect(seen).toEqual({ early: undefined, late: null });
        }),
      ),
    ));
});
