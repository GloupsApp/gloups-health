import { describe, expect, it } from 'bun:test';
import { Array as Arr, Deferred, Effect, Fiber, Metric, Record as Rec, Schema, Stream, String as Str, Tracer } from 'effect';

import { ask, answerTo, type Question } from '../../src/engine/ask.ts';
import { type Call, rounds } from '../../src/engine/rounds.ts';
import { defineTool } from '../../src/engine/tool-schema.ts';
import { breaks, calls, cut, type Reply, says, stalls, USED } from '../provider-stub.ts';
import { engine, HAIKU, sam, scoped, SONNET } from './engine.ts';

const lookUp = defineTool({
  name: 'lookup',
  description: 'Cherche un aliment.',
  input: Schema.Struct({ food: Schema.String }),
  run: () => Effect.succeed('130 kcal'),
});
const looking = calls({ id: 'toolu_1', name: 'lookup', input: { food: 'riz marqué' } });
const call: Call = {
  caller: sam,
  effort: 'low',
  max: 3,
  mustAnswer: false,
  purpose: 'coach',
  system: 'Tu es le coach.',
  text: 'Que manger, texte marqué ?',
  tools: [lookUp],
};
const photo = { data: new Uint8Array([255, 216]), mediaType: 'image/jpeg' } as const;
const Named = Schema.Struct({ name: Schema.String });
const question: Question<typeof Named.Type> = {
  answer: Named,
  caller: sam,
  effort: 'low',
  purpose: 'text',
  system: 'Estime.',
  text: 'du riz',
};

/** What a row holds after this many rounds of the stub. */
const after = (rounds: number) => ({
  inputTokens: rounds * (USED.fresh + USED.cacheWrite + USED.cacheRead),
  cacheWriteTokens: rounds * USED.cacheWrite,
  cachedTokens: rounds * USED.cacheRead,
  outputTokens: rounds * USED.output,
});

/** The rows a call wrote, however it ended. */
const rowsOf = Effect.fnUntraced(function* (replies: readonly Reply[], ...[options]: [options?: Partial<Call>]) {
  const { layer, spent } = yield* engine(replies);
  yield* rounds({ ...call, ...options }).pipe(Stream.runDrain, Effect.exit, Effect.provide(layer));
  return spent;
});

/** The rows of a call interrupted once the model went silent. */
const rowsCancelled = Effect.fnUntraced(function* (replies: readonly Reply[]) {
  const { dropped, layer, spent } = yield* engine(replies);
  const heard = yield* Deferred.make<void>();
  const running = yield* rounds(call).pipe(
    Stream.runForEach(({ _tag }) => (_tag === 'Text' ? Deferred.succeed(heard, undefined) : Effect.void)),
    Effect.provide(layer),
    Effect.forkScoped,
  );
  yield* Deferred.await(heard);
  yield* Fiber.interrupt(running);
  yield* dropped;
  return spent;
});

describe('spending', () => {
  it('is one row for a call, whatever its rounds, with cache writes at their own price', () =>
    Effect.gen(function* () {
      const [row, ...others] = yield* rowsOf([looking, says('Du riz.')], { image: photo, purpose: 'photo' });
      expect(others).toEqual([]);
      expect(row).toEqual({
        ...after(2),
        costUsd: expect.any(Number),
        durationMs: expect.any(Number),
        model: SONNET,
        person: sam.person,
        purpose: 'photo',
      });
      // 20 plain, 80 written, 200 read back and 10 answered, in the United States.
      expect(row?.costUsd).toBeCloseTo(((20 * 2 + 80 * 2.5 + 200 * 0.1 + 10 * 10) / 1_000_000) * 1.1, 12);
    }).pipe(scoped));

  it('follows the price of the model for words', () =>
    Effect.gen(function* () {
      const [row] = yield* rowsOf([says('Du riz.')]);
      expect(row?.model).toBe(HAIKU);
      expect(row?.costUsd).toBeCloseTo(((10 * 0.1 + 40 * 0.125 + 100 * 0.01 + 5 * 0.5) / 1_000_000) * 1.1, 12);
    }).pipe(scoped));

  it('is nobody’s when the call is', () =>
    Effect.gen(function* () {
      const [row] = yield* rowsOf([says('6')], { caller: { language: 'fr', person: null }, purpose: 'macros' });
      expect(row).toMatchObject({ person: null, purpose: 'macros' });
    }).pipe(scoped));

  it('is counted when a later round fails', () =>
    Effect.gen(function* () {
      const refused = yield* rowsOf([looking, { status: 529 }]);
      const midway = yield* rowsOf([looking, breaks('overloaded_error', 'Du')]);
      expect(refused).toMatchObject([after(1)]);
      expect(midway).toMatchObject([after(1)]);
    }).pipe(scoped));

  it('is counted when the call is cancelled after a round', () =>
    Effect.gen(function* () {
      const spent = yield* rowsCancelled([looking, stalls('Du riz')]);
      expect(spent).toMatchObject([after(1)]);
    }).pipe(scoped));

  it('is counted when the call is cancelled while a tool runs', () =>
    Effect.gen(function* () {
      const { layer, spent } = yield* engine([looking]);
      const started = yield* Deferred.make<void>();
      const endless = { ...lookUp, run: () => Deferred.succeed(started, undefined).pipe(Effect.andThen(Effect.never)) };
      const running = yield* rounds({ ...call, tools: [endless] }).pipe(
        Stream.runDrain,
        Effect.provide(layer),
        Effect.forkScoped,
      );
      yield* Deferred.await(started);
      yield* Fiber.interrupt(running);
      expect(spent).toMatchObject([after(1)]);
    }).pipe(scoped));

  it('has no row when no round said what it used', () =>
    Effect.gen(function* () {
      const refused = yield* rowsOf([{ status: 429 }]);
      const cancelled = yield* rowsCancelled([stalls('Du riz')]);
      expect(refused).toEqual([]);
      expect(cancelled).toEqual([]);
    }).pipe(scoped));

  it('is a row for each time the question was asked', () =>
    Effect.gen(function* () {
      const { layer, spent } = yield* engine([says('non'), says('{"name":"riz"}')]);
      yield* ask(question).pipe(Stream.runDrain, Effect.provide(layer));
      expect(spent).toMatchObject([after(1), after(1)]);
    }).pipe(scoped));

  it('is written for an answer that cannot be used before the question is asked again', () =>
    Effect.gen(function* () {
      const { bodies, layer, spent } = yield* engine([says('non'), says('{"name":"riz"}')]);
      const atRestart: unknown[] = [];
      yield* ask(question).pipe(
        Stream.runForEach(({ _tag }) =>
          Effect.sync(() => {
            if (_tag === 'Restarted') atRestart.push({ asked: bodies.length, rows: spent.length });
          }),
        ),
        Effect.provide(layer),
      );
      expect(atRestart).toEqual([{ asked: 1, rows: 1 }]);
    }).pipe(scoped));

  it('counts a call made by a tool on its own, and not twice', () =>
    Effect.gen(function* () {
      const { layer, spent } = yield* engine([looking, says('{"name":"riz"}'), says('C’est noté.')]);
      yield* Effect.gen(function* () {
        const context = yield* Effect.context<Effect.Services<ReturnType<typeof answerTo>>>();
        const estimate = {
          ...lookUp,
          run: () => answerTo(question).pipe(Effect.orDie, Effect.as('fait'), Effect.provideContext(context)),
        };
        yield* rounds({ ...call, tools: [estimate] }).pipe(Stream.runDrain);
      }).pipe(Effect.provide(layer));
      expect(spent).toMatchObject([
        { ...after(1), purpose: 'text' },
        { ...after(2), purpose: 'coach' },
      ]);
    }).pipe(scoped));
});

/** What a call left in our telemetry. */
const observed = Effect.fnUntraced(function* (replies: readonly Reply[], ...[cancel]: [cancel?: 'cancel']) {
  const { layer } = yield* engine(replies);
  /** The span of the call as it was when it ended, which is when it is sent. */
  const ended: Record<string, unknown>[] = [];
  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options);
      const end = span.end.bind(span);
      span.end = (...args) => {
        if (span.name === 'model.coach') ended.push({ kind: span.kind, ...Rec.fromEntries(span.attributes) });
        end(...args);
      };
      return span;
    },
  });
  const metrics = yield* rounds(call).pipe(
    Stream.runForEach(({ _tag }) => (cancel === 'cancel' && _tag === 'Text' ? Effect.interrupt : Effect.void)),
    Effect.exit,
    Effect.andThen(Metric.snapshot),
    Effect.provide(layer),
    Effect.withTracer(tracer),
    Effect.provideService(Metric.MetricRegistry, new Map()),
  );
  return {
    metrics: Arr.map(
      Arr.filter(metrics, ({ id }) => Str.startsWith(id, 'gloups_')),
      ({ attributes, id }): Record<string, unknown> => ({ id, ...attributes }),
    ),
    span: ended[0],
  };
});

const CALL = { dependency: 'model', operation: 'coach', provider: 'anthropic' };
const SPAN = {
  'dependency.name': 'model',
  'dependency.operation': 'coach',
  'dependency.provider': 'anthropic',
  kind: 'client',
};

describe('telemetry', () => {
  it('names a call and how it ended, and nothing it said', () =>
    Effect.gen(function* () {
      const { metrics, span } = yield* observed([looking, says('Du riz.')]);
      expect(span).toEqual({ ...SPAN, 'dependency.finish_reason': 'stop', 'dependency.outcome': 'ok' });
      expect(metrics).toEqual([
        { id: 'gloups_api_model_rounds_total', operation: 'coach', reason: 'tool-calls', usage: 'reported' },
        { id: 'gloups_api_model_rounds_total', operation: 'coach', reason: 'stop', usage: 'reported' },
        { id: 'gloups_api_dependency_operations_total', ...CALL, outcome: 'ok' },
        { id: 'gloups_api_dependency_duration_seconds', ...CALL, outcome: 'ok' },
      ]);
    }).pipe(scoped));

  it('tells a round that closed without a reason from one that failed', () =>
    Effect.gen(function* () {
      const closed = yield* observed([cut('Du riz')]);
      expect(closed.metrics[0]).toEqual({
        id: 'gloups_api_model_rounds_total',
        operation: 'coach',
        reason: 'none',
        usage: 'missing',
      });
      const failed = yield* observed([breaks('overloaded_error', 'Du riz')]);
      expect(failed.metrics[0]).toEqual({ id: 'gloups_api_dependency_operations_total', ...CALL, outcome: 'error' });
    }).pipe(scoped));

  it('does not blame an answer that came for the refusal of the next one', () =>
    Effect.gen(function* () {
      const { layer } = yield* engine([says('non'), { status: 529 }]);
      const metrics = yield* ask(question).pipe(
        Stream.runDrain,
        Effect.exit,
        Effect.andThen(Metric.snapshot),
        Effect.provide(layer),
        Effect.provideService(Metric.MetricRegistry, new Map()),
      );
      const operations = Arr.filter(metrics, ({ id }) => id === 'gloups_api_dependency_operations_total');
      expect(Arr.map(operations, ({ attributes, state }) => [attributes?.outcome, state])).toEqual([
        ['ok', { count: 1, incremental: true }],
        ['error', { count: 1, incremental: true }],
      ]);
    }).pipe(scoped));

  it('does not take a call nobody waits for any more for a failure', () =>
    Effect.gen(function* () {
      const { metrics, span } = yield* observed([stalls('Du riz')], 'cancel');
      expect(metrics[0]).toEqual({ id: 'gloups_api_dependency_operations_total', ...CALL, outcome: 'cancelled' });
      expect(span).toMatchObject({ 'dependency.outcome': 'cancelled' });
    }).pipe(scoped));
});
