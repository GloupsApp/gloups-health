import { describe, expect, it } from 'bun:test';
import { MacroWriter, type ProductLabel } from '@gloups/domain/Ai/MacroWriter';
import type { Macro } from '@gloups/domain/rules/macros';
import { Array as Arr, Effect, Fiber, Option, Schedule, Schema } from 'effect';
import { TestClock } from 'effect/testing';

import { MacroWriterLive } from '../../src/macros/writer.ts';
import { engine, scoped } from '../engine/engine.ts';
import { cases } from '../golden/cases.ts';
import { type GoldenCase, goldenRequests } from '../golden/golden.ts';
import { json, type Reply, replyTo, says, stalls } from '../provider-stub.ts';

const isMacros = (golden: GoldenCase): golden is Extract<GoldenCase, { readonly call: 'macros' }> =>
  golden.call === 'macros';

const readMissing = Schema.decodeUnknownEffect(
  Schema.Array(Schema.Literals(['protéines', 'glucides', 'lipides', 'fibres'])),
);

const bread: ProductLabel = {
  name: 'Pain',
  brand: null,
  kcalPer100: 250,
  proteinPer100: 9,
  carbPer100: 45,
  fatPer100: 3,
  fiberPer100: 0,
  ingredients: null,
};
const macros = { proteinG: 9, carbG: 45, fatG: 3, fiberG: 7 };

const complete = (...[product, missing]: [product: ProductLabel, missing: readonly Macro[]]) =>
  MacroWriter.pipe(
    Effect.flatMap((writer) => writer.complete(product, missing)),
    Effect.provide(MacroWriterLive),
  );

const completing = Effect.fnUntraced(function* (replies: readonly Reply[], ...[key]: [key?: string]) {
  const { bodies, layer } = yield* engine(replies, key);
  const found = yield* complete(bread, ['fibres']).pipe(Effect.provide(layer));
  return { bodies, found };
});

describe('the macros a label left out', () => {
  for (const golden of Arr.filter(cases, isMacros)) {
    it(`${golden.name} are asked for with the bytes of today, on nobody's account`, () =>
      Effect.gen(function* () {
        const expected = yield* goldenRequests(`${golden.name}.fr`);
        const missing = yield* readMissing(golden.input.missing);
        const { bodies, layer, spent } = yield* engine(Arr.map(golden.answers, replyTo));
        const found = yield* complete(golden.input.product, missing).pipe(Effect.provide(layer));
        expect(bodies).toEqual([...expected]);
        expect(spent).toMatchObject([{ person: null, purpose: 'macros' }]);
        expect(Option.isSome(found)).toBe(true);
      }).pipe(Effect.orDie, scoped));
  }

  it('are the four the model gives', () =>
    Effect.gen(function* () {
      const { found } = yield* completing([says(json(macros))]);
      expect(found).toEqual(Option.some(macros));
    }).pipe(scoped));

  it('are none when the provider refuses, or answers something else twice', () =>
    Effect.gen(function* () {
      const refused = yield* completing([{ status: 500 }]);
      const unreadable = yield* completing([says('?'), says(json({ ...macros, fiberG: -1 }))]);
      expect([refused.found, unreadable.found]).toEqual([Option.none(), Option.none()]);
    }).pipe(scoped));

  it('are none without a key, and nothing leaves', () =>
    Effect.gen(function* () {
      const { bodies, found } = yield* completing([says(json(macros))], '');
      expect(found).toEqual(Option.none());
      expect(bodies).toEqual([]);
    }).pipe(scoped));

  it('are none after eight seconds, and the call is dropped', () =>
    Effect.gen(function* () {
      const { bodies, dropped, layer } = yield* engine([stalls('{"proteinG"')]);
      const filling = yield* complete(bread, ['fibres']).pipe(Effect.provide(layer), Effect.forkScoped);
      yield* Effect.suspend(() => (bodies.length === 0 ? Effect.fail('not asked yet' as const) : Effect.void)).pipe(
        Effect.retry(Schedule.spaced('5 millis')),
        Effect.timeout('3 seconds'),
        TestClock.withLive,
        Effect.orDie,
      );
      yield* TestClock.adjust('7 seconds');
      expect(filling.pollUnsafe()).toBeUndefined();
      yield* TestClock.adjust('1 second');
      const found = yield* Fiber.join(filling);
      expect(found).toEqual(Option.none());
      yield* dropped.pipe(TestClock.withLive, Effect.orDie);
    }).pipe(Effect.provide(TestClock.layer()), scoped));
});
