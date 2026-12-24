import { describe, expect, it } from 'bun:test';
import { Array as Arr, Cause, Effect, Metric, Schema } from 'effect';
import { HttpServerRequest, HttpServerResponse } from 'effect/http';
import { observeDependency, observeRequests, recordFailure } from './Metrics.ts';

/** What an effect counted, apart from every other test. */
const counted = <A, E>(effect: Effect.Effect<A, E>) =>
  effect.pipe(
    Effect.exit,
    Effect.andThen(Metric.snapshot),
    Effect.map((metrics) => {
      const counters = Arr.filter(metrics, ({ type }) => type === 'Counter');
      return Arr.map(counters, ({ id, attributes, state }) => ({ id, attributes, state }));
    }),
    Effect.provideService(Metric.MetricRegistry, new Map()),
  );

const request = HttpServerRequest.fromWeb(new Request('http://localhost/meals/synthetic?q=synthetic'));
const answering = <E>(handler: Effect.Effect<HttpServerResponse.HttpServerResponse, E>) =>
  observeRequests(handler).pipe(
    Effect.withSpan('http.server GET'),
    Effect.provideService(HttpServerRequest.HttpServerRequest, request),
  );

class SyntheticFailure extends Schema.TaggedError<SyntheticFailure, { readonly brand: unique symbol }>()(
  'SyntheticFailure',
  { text: Schema.String },
) {}

const check = <E>(name: string, test: Effect.Effect<void, E>) => it(name, () => Effect.runPromise(test));

describe('a request', () => {
  check(
    'is counted by the template of its route',
    Effect.gen(function* () {
      const handler = Effect.annotateCurrentSpan('http.route', '/meals/:id').pipe(
        Effect.as(HttpServerResponse.empty({ status: 204 })),
      );
      const all = yield* handler.pipe(answering, counted);
      expect(all).toEqual([
        {
          id: 'gloups_api_http_requests_total',
          attributes: { method: 'GET', route: '/meals/:id', status_code: '204' },
          state: { count: 1, incremental: true },
        },
      ]);
    }),
  );

  check(
    'is counted without its path when no route matched',
    Effect.gen(function* () {
      const [requests] = yield* HttpServerResponse.empty({ status: 404 }).pipe(Effect.succeed, answering, counted);
      expect(requests?.attributes).toEqual({ method: 'GET', route: 'other', status_code: '404' });
    }),
  );

  check(
    'that fails for a reason nobody declared is a failure of ours',
    Effect.gen(function* () {
      const all = yield* SyntheticFailure.make({ text: 'une pomme' }).pipe(Effect.fail, answering, counted);
      expect(Arr.map(all, ({ id, attributes }) => ({ id, attributes }))).toEqual([
        { id: 'gloups_api_failures_total', attributes: { component: 'http', error_kind: 'SyntheticFailure' } },
        {
          id: 'gloups_api_http_requests_total',
          attributes: { method: 'GET', route: 'other', status_code: '500' },
        },
      ]);
    }),
  );

  check(
    'the caller gave up on is not',
    Effect.gen(function* () {
      const all = yield* Effect.interrupt.pipe(answering, counted);
      expect(Arr.map(all, ({ id }) => id)).toEqual(['gloups_api_http_requests_total']);
    }),
  );
});

check(
  'a failure is counted by its kind, never by what it says',
  Effect.gen(function* () {
    const [failure] = yield* counted(recordFailure('stream', Cause.die(new Error('une pomme'))));
    expect(failure).toMatchObject({ attributes: { component: 'stream', error_kind: 'Error' }, state: { count: 1 } });
  }),
);

check(
  'a call to a dependency is counted by how it ended',
  Effect.gen(function* () {
    const observed = observeDependency({ dependency: 'catalog', operation: 'product', provider: 'open-food-facts' });
    const labels = { dependency: 'catalog', operation: 'product', provider: 'open-food-facts' };
    const [passed] = yield* Effect.void.pipe(observed, counted);
    const [failed] = yield* SyntheticFailure.make({ text: 'synthetic' }).pipe(Effect.fail, observed, counted);
    expect(passed?.attributes).toEqual({ ...labels, outcome: 'ok' });
    // Someone who closes the page is not a failure of the food database.
    const [left] = yield* Effect.interrupt.pipe(observed, counted);
    expect(failed?.attributes).toEqual({ ...labels, outcome: 'error' });
    expect(left?.attributes).toEqual({ ...labels, outcome: 'cancelled' });
  }),
);
