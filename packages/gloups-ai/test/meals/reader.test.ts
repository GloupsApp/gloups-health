import { describe, expect, it } from 'bun:test';
import type { Estimation } from '@gloups/domain/Ai/Estimation';
import type { PhotoRequest, TextRequest } from '@gloups/domain/Ai/MealReader';
import { Array as Arr, Deferred, Effect, Fiber, Option, Stream, String as Str, Tracer } from 'effect';
import { Digest } from 'effect/crypto';

import { cacheKey } from '../../src/meals/cache-key.ts';
import { HAIKU, sam, scoped, SONNET } from '../engine/engine.ts';
import { json, says, stalls } from '../provider-stub.ts';
import { reader } from './reader.ts';

const record = { timeZone: 'Europe/Paris', corrections: [], meals: [], fixes: [] };
/** Half past seven in Paris. */
const BREAKFAST = Date.UTC(2026, 10, 18, 6, 30);
const croissant: TextRequest = { ...sam, text: 'un croissant', eatenAt: BREAKFAST, record };

const none = { kcal: null, proteinG: null, carbG: null, fatG: null, fiberG: null, alcoholG: null };
const guess = { kcal: 300, proteinG: 6, carbG: 65, fatG: 1, fiberG: 2, alcoholG: 0 };
const table = { kcal: 290, proteinG: 5.8, carbG: 63.6, fatG: 0.8, fiberG: 1.6, alcoholG: 0 };
/** White rice, matched to its entry in the table. */
const food = {
  name: 'Riz blanc',
  quantity: 200,
  unit: 'g',
  grams: 200,
  ciqualCode: 9104,
  hidden: false,
  alternatives: [],
  confidence: 0.9,
};
const meal = { title: 'Riz', mealType: 'breakfast', uncertainty: 0.15, notFood: false, scale: '' } as const;
const guessed: Estimation = { ...meal, items: [{ ...food, ...guess }] };
const grounded: Estimation = { ...meal, items: [{ ...food, ...table }] };

describe('a sentence', () => {
  it('is estimated with the figures of the table, and remembered', () =>
    Effect.gen(function* () {
      const { bodies, meals, spent } = yield* reader([says(json(guessed))]);
      const before = yield* meals.remembered(croissant);
      expect(before).toEqual(Option.none());

      const answer = yield* meals.text(croissant);
      expect(answer).toEqual({ estimation: grounded, model: HAIKU });

      const again = yield* meals.remembered({ ...croissant, text: '  Un   CROISSANT ' });
      expect(again).toEqual(Option.some(answer));
      expect(bodies).toHaveLength(1);
      expect(Arr.map(spent, ({ purpose }) => purpose)).toEqual(['text']);
    }).pipe(scoped));

  it('is not remembered for another hour, language or person with habits', () =>
    Effect.gen(function* () {
      const { meals } = yield* reader([says(json(guessed))]);
      yield* meals.text(croissant);
      const others: readonly TextRequest[] = [
        { ...croissant, eatenAt: BREAKFAST + 3_600_000 },
        { ...croissant, record: { ...record, timeZone: 'America/Montreal' } },
        { ...croissant, language: 'en' },
        { ...croissant, record: { ...record, corrections: ['sans beurre'] } },
        { ...croissant, record: { ...record, meals: [{ title: 'Croissant', items: [] }] } },
      ];
      const found = yield* Effect.forEach(others, (request) => meals.remembered(request), { concurrency: 1 });
      expect(found).toEqual(Arr.map(others, () => Option.none()));
    }).pipe(scoped));

  it('is remembered for someone else who asked the same', () =>
    Effect.gen(function* () {
      const { meals } = yield* reader([says(json(guessed))]);
      yield* meals.text(croissant);
      const theirs = yield* meals.remembered({ ...croissant, person: null, eatenAt: BREAKFAST + 60_000 });
      expect(Option.isSome(theirs)).toBe(true);
    }).pipe(scoped));

  it('is asked again when the copy kept no longer reads as an estimate', () =>
    Effect.gen(function* () {
      const { kept, meals } = yield* reader([says(json(guessed)), says(json(guessed))]);
      yield* meals.text(croissant);
      const [key = ''] = [...kept.keys()];
      kept.set(key, json({ estimation: { title: 'Croissant' }, model: HAIKU }));
      const stale = yield* meals.remembered(croissant);
      expect(stale).toEqual(Option.none());

      const answer = yield* meals.text(croissant);
      const fresh = yield* meals.remembered(croissant);
      expect(fresh).toEqual(Option.some(answer));
    }).pipe(scoped));

  it('is not remembered when it named no food', () =>
    Effect.gen(function* () {
      const { kept, meals } = yield* reader([says(json({ ...guessed, notFood: true }))]);
      const { estimation } = yield* meals.text(croissant);
      expect(estimation.notFood).toBe(true);
      expect(kept.size).toBe(0);
    }).pipe(scoped));

  it('is not remembered when no answer came', () =>
    Effect.gen(function* () {
      const { kept, meals } = yield* reader([says('non'), says('toujours pas')]);
      const { code } = yield* Effect.flip(meals.text(croissant));
      expect(code).toBe('ai_unreadable');
      expect(kept.size).toBe(0);
    }).pipe(scoped));
});

describe('foods to add to a meal', () => {
  it('come as servings, with nothing left to settle', () =>
    Effect.gen(function* () {
      const { kept, meals } = yield* reader([says(json(guessed))]);
      const foods = yield* meals.foods(croissant);
      expect(foods).toEqual(
        Option.some([{ name: 'Riz blanc', hidden: false, portion: { quantity: 200, unit: 'g', grams: 200, ...table } }]),
      );
      expect(kept.size).toBe(0);
    }).pipe(scoped));

  it('are none when the sentence names no food', () =>
    Effect.gen(function* () {
      const { meals } = yield* reader([says(json({ ...guessed, notFood: true }))]);
      const foods = yield* meals.foods(croissant);
      expect(foods).toEqual(Option.none());
    }).pipe(scoped));
});

const photo: PhotoRequest = {
  ...sam,
  image: new Uint8Array([255, 216]),
  mediaType: 'image/jpeg',
  eatenAt: BREAKFAST,
  record,
};

describe('a photo', () => {
  const seen = json({ ...meal, items: [{ ...food, ...none }] });
  /** The food is whole, the answer is not. */
  const cutShort = `{"title":"Riz","items":[${json({ ...food, ...none })},{"na`;
  const part = { _tag: 'Part', part: { ...food, ...table } } as const;
  const done = { _tag: 'Done', model: SONNET, value: grounded } as const;

  it('gives each food with the figures of the table, then the whole', () =>
    Effect.gen(function* () {
      const { kept, meals, spent } = yield* reader([says(seen)]);
      const written = yield* Stream.runCollect(meals.photo(photo));
      expect(written).toEqual([part, done]);
      expect(kept.size).toBe(0);
      expect(Arr.map(spent, ({ model, purpose }) => ({ model, purpose }))).toEqual([{ model: SONNET, purpose: 'photo' }]);
    }).pipe(scoped));

  it('says so when it starts over', () =>
    Effect.gen(function* () {
      const { meals } = yield* reader([says(cutShort), says(seen)]);
      const written = yield* Stream.runCollect(meals.photo(photo));
      expect(written).toEqual([part, { _tag: 'Restarted' }, part, done]);
    }).pipe(scoped));

  it('hands over a food while the rest is being written, and stops when asked to', () =>
    Effect.gen(function* () {
      const { dropped, meals } = yield* reader([stalls(cutShort)]);
      const first = yield* Deferred.make<unknown>();
      const reading = yield* meals
        .photo(photo)
        .pipe(Stream.runForEach((written) => Deferred.succeed(first, written)), Effect.forkScoped);
      const shown = yield* Deferred.await(first);
      expect(shown).toEqual(part);
      yield* Fiber.interrupt(reading);
      yield* dropped;
    }).pipe(scoped));
});

describe('a correction', () => {
  const correction = {
    ...sam,
    previous: grounded,
    correction: 'moitié moins',
    eatenAt: BREAKFAST,
    timeZone: 'Europe/Paris',
  };

  it('answers the whole meal again, and is not shared', () =>
    Effect.gen(function* () {
      const { kept, meals, spent } = yield* reader([says(json(guessed))]);
      const answer = yield* meals.correction(correction);
      expect(answer).toEqual({ estimation: grounded, model: HAIKU });
      expect(kept.size).toBe(0);
      expect(Arr.map(spent, ({ purpose }) => purpose)).toEqual(['correction']);
    }).pipe(scoped));

  it('accepts a meal logged long ago, outside what an answer may hold', () =>
    Effect.gen(function* () {
      const { bodies, meals } = yield* reader([says(json(guessed))]);
      const title = Str.repeat('x', 200);
      yield* meals.correction({ ...correction, previous: { ...grounded, title } });
      expect(bodies[0]).toContain(title);
    }).pipe(scoped));
});

/*
 * These digests were written by today's server, so answers already paid for
 * stay reachable. French keeps them: the prompts were French then too.
 */
describe('the key a sentence is remembered by', () => {
  const personal = { habits: 'h', portions: 'p', corrections: ['c1', 'c2'] };
  const keyOf = (text: string, language: 'en' | 'fr') =>
    cacheKey({ hour: 8, language, personal, text }).pipe(Effect.provide(Digest.layerWebCrypto), Effect.runPromise);
  const french = 'd3d47ae6637262c20e0d29ca2201dcc0764e9776289d6ec26a8e972bde76f3c9';

  it('is the one it had, however the sentence is spaced or cased', () =>
    keyOf('  Un   CROISSANT ', 'fr').then((key) => expect(key).toBe(french)));

  it('keeps an answer named in English apart from the French one', () =>
    keyOf('un croissant', 'en').then((key) => expect(key).not.toBe(french)));
});

describe('its calls', () => {
  it('are traced under who asked, and not under what built the reader', () =>
    Effect.gen(function* () {
      const calls: string[] = [];
      const tracer = Tracer.make({
        span: (options) => {
          const span = new Tracer.NativeSpan(options);
          if (Str.startsWith('model.')(options.name)) calls.push(span.traceId);
          return span;
        },
      });
      const traceOf = Effect.map(Effect.currentSpan, ({ traceId }) => traceId);
      const { building, meals } = yield* reader([says(json(guessed)), says(json(guessed))]).pipe(
        Effect.zipWith(traceOf, (built, building) => ({ building, meals: built.meals })),
        Effect.withSpan('building', { root: true }),
        Effect.withTracer(tracer),
      );

      const asking = yield* meals.text(croissant).pipe(
        Effect.andThen(Stream.runDrain(meals.photo(photo))),
        Effect.andThen(traceOf),
        Effect.withSpan('asking', { root: true }),
        Effect.withTracer(tracer),
      );
      expect(asking).not.toBe(building);
      expect(calls).toEqual([asking, asking]);
    }).pipe(scoped));
});
