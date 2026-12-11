import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Option, Schema, String as Str, Tracer } from 'effect';
import { privateTracer } from './private-tracer';

interface Recorded {
  options: Parameters<Tracer.Tracer['span']>[0];
  attributes: Map<string, unknown>;
  events: string[];
  exit?: unknown;
}

function recordingTracer() {
  const spans: Recorded[] = [];
  const native = Tracer.make({
    span(options) {
      const recorded: Recorded = { options, attributes: new Map(), events: [] };
      spans.push(recorded);
      const span = new Tracer.NativeSpan(options);
      return Object.assign(span, {
        attribute: (key: string, value: unknown) => recorded.attributes.set(key, value),
        event: (name: string) => recorded.events.push(name),
        end: (_time: bigint, exit: unknown) => {
          recorded.exit = exit;
        },
      });
    },
  });
  return { native, spans };
}

/** Runs the effect under the tracer, whether it succeeds or fails. */
const traced = <A, E>(tracer: Tracer.Tracer, effect: Effect.Effect<A, E>) =>
  effect.pipe(Effect.provideService(Tracer.Tracer, tracer), Effect.exit);

class SyntheticFailure extends Schema.TaggedError<SyntheticFailure, { readonly brand: unique symbol }>()(
  'SyntheticFailure',
  { message: Schema.String },
) {}

describe('the private tracer', () => {
  it('lets only the listed attributes through', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { native, spans } = recordingTracer();
        yield* traced(
          privateTracer(native, 1),
          Effect.void.pipe(
            Effect.withSpan('call', {
              attributes: {
                'http.route': '/meals/:id',
                'http.response.status_code': 200,
                'url.full': 'https://api.gloups.app/foods?q=synthetic',
                'db.query.text': 'select 1',
                'gen_ai.prompt': 'synthetic',
              },
            }),
          ),
        );
        expect([...(spans[0]?.attributes.keys() ?? [])].sort()).toEqual([
          'http.response.status_code',
          'http.route',
        ]);
      }),
    ));

  it('keeps what a model call cost and how it ended, and nothing it said', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { native, spans } = recordingTracer();
        yield* traced(
          privateTracer(native, 1),
          Effect.void.pipe(
            Effect.withSpan('call', {
              attributes: {
                'dependency.finish_reason': 'length',
                'gen_ai.usage.input_tokens': 120,
                'gen_ai.usage.output_tokens': 30,
                'gen_ai.prompt': 'synthetic',
                'gen_ai.response.id': 'synthetic',
                'gen_ai.response.model': 'synthetic',
              },
            }),
          ),
        );
        expect([...(spans[0]?.attributes.keys() ?? [])].sort()).toEqual([
          'dependency.finish_reason',
          'gen_ai.usage.input_tokens',
          'gen_ai.usage.output_tokens',
        ]);
      }),
    ));

  it('refuses a listed attribute that holds a long or structured value', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { native, spans } = recordingTracer();
        yield* traced(
          privateTracer(native, 1),
          Effect.void.pipe(
            Effect.withSpan('call', {
              attributes: { 'http.route': Str.repeat('x', 129), 'gloups.outcome': { text: 'synthetic' } },
            }),
          ),
        );
        expect(spans[0]?.attributes.size).toBe(0);
      }),
    ));

  it('drops span events', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { native, spans } = recordingTracer();
        yield* traced(
          privateTracer(native, 1),
          Effect.gen(function* () {
            const span = yield* Effect.currentSpan;
            span.event('synthetic', 0n);
          }).pipe(Effect.withSpan('call')),
        );
        expect(spans[0]?.events).toEqual([]);
      }),
    ));

  it('reports a failure by its kind and loses its message', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { native, spans } = recordingTracer();
        yield* traced(
          privateTracer(native, 1),
          Effect.fail(SyntheticFailure.make({ message: 'the meal text' })).pipe(Effect.withSpan('call')),
        );
        expect(spans[0]?.attributes.get('error.type')).toBe('SyntheticFailure');
        expect(Bun.inspect(spans[0]?.exit)).not.toContain('the meal text');
      }),
    ));

  it('starts its own trace when a client sends one', () => {
    const { native, spans } = recordingTracer();
    const remote = Tracer.externalSpan({ traceId: Str.repeat('a', 32), spanId: Str.repeat('b', 16), sampled: false });
    const span = privateTracer(native, 1).span({
      name: 'POST',
      parent: Option.some(remote),
      annotations: remote.annotations,
      links: [],
      startTime: 0n,
      kind: 'server',
      root: false,
      sampled: false,
    });
    expect(Option.isNone(span.parent)).toBe(true);
    expect(span.traceId).not.toBe(Str.repeat('a', 32));
    expect(span.sampled).toBe(true);
    expect(spans).toHaveLength(1);
  });

  it('samples whole traces at the root', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { native, spans } = recordingTracer();
        yield* traced(
          privateTracer(native, 0.5, () => 0.9),
          Effect.void.pipe(Effect.withSpan('child'), Effect.withSpan('root')),
        );
        expect(Arr.map(spans, (one) => one.options.sampled)).toEqual([false, false]);
      }),
    ));
});
