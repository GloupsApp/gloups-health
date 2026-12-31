import { describe, expect, it } from 'bun:test';
import { CoachActions } from '@gloups/domain/Ai/CoachActions';
import { type CoachEvent, CoachVoice } from '@gloups/domain/Ai/CoachVoice';
import { Array as Arr, Deferred, Effect, Fiber, Layer, Queue, Stream, String as Str, Tracer } from 'effect';
import { TestClock } from 'effect/testing';

import { CoachVoiceLive, joinWords } from '../../src/coach/voice.ts';
import { engine, HAIKU, scoped } from '../engine/engine.ts';
import type { ActionResult } from '../golden/golden.ts';
import { breaks, calls, cut, type Reply, says, stalls } from '../provider-stub.ts';
import { answered, inputOf, journal } from './coach.ts';
import { requestOf } from './request.ts';

const wrote = (text: string) => ({ _tag: 'Wrote', text }) as const;
const working = (tool: Extract<CoachEvent, { _tag: 'Working' }>['tool']) => ({ _tag: 'Working', tool }) as const;
const restarted = { _tag: 'Restarted' } as const;
const answer = (event: Partial<Extract<CoachEvent, { _tag: 'Answered' }>>) =>
  ({ _tag: 'Answered', text: '', meals: [], lever: null, plate: null, ...event }) as const;

const apple = { id: 'meal-3', title: 'Pomme', totalKcal: 78 };
const noted = { ...apple, action: 'logged' } as const;
const logging = (id: string) => ({ id, name: 'log_meal', input: { description: 'une pomme' } });
const plate = {
  title: 'Your dinner',
  items: [
    { name: 'cod', quantity: '150 g' },
    { name: 'olive oil', quantity: '1 c. à c.' },
  ],
  totalKcal: 420,
  proteinG: 38,
};

/** The stub gives everything at once, but a slow machine may cut the words in two. */
const joined = (events: readonly CoachEvent[]) =>
  Arr.reduce(events, Arr.empty<CoachEvent>(), (told, event) => {
    const last = told.at(-1);
    return event._tag === 'Wrote' && last?._tag === 'Wrote'
      ? [...told.slice(0, -1), wrote(last.text + event.text)]
      : [...told, event];
  });

const eventsOf = (input: Parameters<typeof answered>[0]) =>
  answered(input).pipe(Effect.map(({ events }) => joined(events)));

describe('an answer', () => {
  it('is told as it is written, then whole', () =>
    Effect.gen(function* () {
      const { asked, events, spent } = yield* answered({ replies: [says('Une omelette', ' et une salade.')] });
      const text = 'Une omelette et une salade.';
      expect(joined(events)).toEqual([wrote(text), answer({ text })]);
      expect(asked).toEqual([]);
      expect(Arr.map(spent, ({ model, purpose }) => ({ model, purpose }))).toEqual([{ model: HAIKU, purpose: 'coach' }]);
    }).pipe(Effect.orDie, scoped));

  it('withdraws what was said on the way to a tool, and only that', () =>
    Effect.gen(function* () {
      const events = yield* eventsOf({
        replies: [
          calls(logging('toolu_1'), 'Je la note.'),
          calls({ id: 'toolu_2', name: 'read_weights', input: { weeks: 2 } }),
          says('Voilà.'),
        ],
        results: [{ meal: apple }, { weighIns: [] }],
      });
      expect(events).toEqual([
        wrote('Je la note.'),
        restarted,
        working('log_meal'),
        working('read_weights'),
        wrote('Voilà.'),
        answer({ text: 'Voilà.', meals: [noted] }),
      ]);
    }).pipe(Effect.orDie, scoped));

  it('comes with the meals touched, the plate in their units and the challenge chosen', () =>
    Effect.gen(function* () {
      const events = yield* eventsOf({
        request: { language: 'en' },
        replies: [
          calls(logging('toolu_1')),
          calls({ id: 'toolu_2', name: 'remove_meal', input: { mealId: 'meal-2' } }),
          calls({ id: 'toolu_3', name: 'show_plate', input: plate }),
          calls({ id: 'toolu_4', name: 'set_lever', input: { title: '25 g of fiber', kind: 'fiber', target: 25 } }),
          says('Here you go.'),
        ],
        results: [{ meal: apple }, { meal: { ...apple, id: 'meal-2' } }],
      });
      expect(events.at(-1)).toEqual(
        answer({
          text: 'Here you go.',
          meals: [noted, { ...noted, id: 'meal-2', action: 'removed' }],
          plate: { ...plate, items: [{ name: 'cod', quantity: '150 g' }, { name: 'olive oil', quantity: '1 tsp' }] },
          lever: { weekOf: '2026-11-16', title: '25 g of fiber', kind: 'fiber', target: 25 },
        }),
      );
    }).pipe(Effect.orDie, scoped));

  it('says what was done after six rounds without one', () =>
    Effect.gen(function* () {
      const { bodies, events } = yield* answered({
        replies: Arr.makeBy(7, (at) => calls(logging(`toolu_${at}`), 'Je la note.')),
        results: Arr.makeBy(6, (): ActionResult => ({ meal: apple })),
      });
      expect(bodies).toHaveLength(6);
      const done = Arr.join(Arr.makeBy(6, () => 'Pomme noté, 78 kcal.'), ' ');
      expect(joined(events).slice(-2)).toEqual([working('log_meal'), answer({ text: done, meals: Arr.makeBy(6, () => noted) })]);
    }).pipe(Effect.orDie, scoped));

  it.each([
    ['fr', 'a plate', { name: 'show_plate', input: plate }, 'Voici une idée, avec les quantités juste en dessous.'],
    ['en', 'nothing', { name: 'read_weights', input: { weeks: 1 } }, "I couldn't get to the end of that. Could you rephrase?"],
  ] as const)('has words of its own in %s when it ends on %s', (language, _, tool, text) =>
    Effect.gen(function* () {
      const events = yield* eventsOf({
        request: { language },
        replies: [calls({ id: 'toolu_1', ...tool }), says()],
        results: [{ weighIns: [] }],
      });
      expect(events.at(-1)).toMatchObject({ _tag: 'Answered', text });
    }).pipe(Effect.orDie, scoped));

  it('ends as it stands when the connection closes early', () =>
    Effect.gen(function* () {
      const events = yield* eventsOf({ replies: [cut('Une omelette')] });
      expect(events).toEqual([wrote('Une omelette'), answer({ text: 'Une omelette' })]);
    }).pipe(Effect.orDie, scoped));

  it.each([
    ['refuses', [{ status: 429 }], 'ai_rate_limited'],
    ['gives up midway', [breaks('overloaded_error', 'Une')], 'ai_overloaded'],
    ['gives up after a gesture', [calls(logging('toolu_1')), { status: 401 }], 'ai_credential_invalid'],
  ] as const)('fails when the provider %s', (_, replies: readonly Reply[], expected) =>
    Effect.gen(function* () {
      const { code } = yield* answered({ replies, results: [{ meal: apple }] }).pipe(Effect.flip);
      expect(code).toBe(expected);
    }).pipe(Effect.orDie, scoped));

  it('is shown while it is written, stops when asked to, and counts under who asked', () =>
    Effect.gen(function* () {
      const traces: string[] = [];
      const tracer = Tracer.make({
        span: (options) => {
          const span = new Tracer.NativeSpan(options);
          if (Str.startsWith('model.')(options.name)) traces.push(span.traceId);
          return span;
        },
      });
      const { dropped, layer } = yield* engine([stalls('Une omelette')]);
      const context = yield* CoachVoiceLive.pipe(
        Layer.provide(layer),
        Layer.build,
        Effect.withSpan('building', { root: true }),
        Effect.withTracer(tracer),
      );
      const request = yield* Effect.flatMap(inputOf('coach-bare'), requestOf);
      const first = yield* Deferred.make<CoachEvent>();
      const asking = yield* Deferred.make<string>();
      const { actions } = journal([]);
      const reading = yield* Effect.currentSpan.pipe(
        Effect.flatMap(({ traceId }) => Deferred.succeed(asking, traceId)),
        Effect.andThen(CoachVoice),
        Effect.flatMap((voice) => Stream.runForEach(voice.answer(request), (event) => Deferred.succeed(first, event))),
        Effect.withSpan('asking', { root: true }),
        Effect.withTracer(tracer),
        Effect.provide(context),
        Effect.provideService(CoachActions, actions),
        Effect.forkScoped,
      );
      const shown = yield* Deferred.await(first);
      expect(shown).toEqual(wrote('Une omelette'));
      yield* Fiber.interrupt(reading);
      yield* dropped;
      const traceId = yield* Deferred.await(asking);
      expect(traces).toEqual([traceId]);
    }).pipe(Effect.orDie, scoped));
});

describe('words', () => {
  const telling = Effect.gen(function* () {
    const events = yield* Queue.unbounded<CoachEvent>();
    const told: CoachEvent[] = [];
    yield* joinWords(Stream.fromQueue(events)).pipe(
      Stream.runForEach((event) => Effect.sync(() => void told.push(event))),
      Effect.forkScoped,
    );
    const say = (...said: CoachEvent[]) => Effect.andThen(Queue.offerAll(events, said), TestClock.adjust(0));
    return { say, told };
  });

  it('are joined over 200 ms, in order', () =>
    Effect.gen(function* () {
      const { say, told } = yield* telling;
      yield* say(wrote('Une '));
      yield* TestClock.adjust(150);
      yield* say(wrote('omelette'));
      yield* TestClock.adjust(49);
      expect(told).toEqual([]);
      yield* TestClock.adjust(1);
      expect(told).toEqual([wrote('Une omelette')]);

      // Nothing is told of a silence, and the wait starts again with the next words.
      yield* TestClock.adjust(1000);
      yield* say(wrote(' et'));
      yield* TestClock.adjust(199);
      expect(told).toHaveLength(1);
      yield* TestClock.adjust(1);
      expect(told).toEqual([wrote('Une omelette'), wrote(' et')]);
    }).pipe(Effect.provide(TestClock.layer()), scoped));

  it('keep their place around a tool, which waits for nothing', () =>
    Effect.gen(function* () {
      const { say, told } = yield* telling;
      yield* say(wrote('Je '), wrote('note.'), restarted, working('log_meal'), wrote('Fait'));
      expect(told).toEqual([wrote('Je note.'), restarted, working('log_meal')]);
      yield* TestClock.adjust(200);
      expect(told).toEqual([wrote('Je note.'), restarted, working('log_meal'), wrote('Fait')]);
    }).pipe(Effect.provide(TestClock.layer()), scoped));
});
