import { beforeEach, describe, expect, it } from 'bun:test';
import * as Cloudflare from '@alchemy.run/cloudflare';
import { type MobileEvent, mobileEventBatchSchema } from '@gloups/contracts';
import { RuntimeContext } from 'alchemy';
import { Array as Arr, Effect, Layer, Metric, Option, Schema } from 'effect';
import { MobileEvents, MobileEventsLive } from './MobileEvents.ts';

const written: Cloudflare.AnalyticsEngine.DataPoint[] = [];
let failing = false;

const Rows = Layer.succeed(Cloudflare.AnalyticsEngine.WriteDataset, () =>
  Effect.succeed<Cloudflare.AnalyticsEngine.DatasetClient>({
    raw: Effect.die('not used'),
    writeDataPoint: (point) =>
      failing
        ? Effect.fail(new Cloudflare.AnalyticsEngine.DatasetError({ message: 'full', cause: new Error('full') }))
        : Effect.sync(() => {
            written.push(point);
          }),
  }),
);
const Runtime = Layer.succeed(RuntimeContext, {} as RuntimeContext['Service']);

const event = {
  name: 'screen',
  operation: 'meal',
  outcome: 'success',
  platform: 'ios',
  release: 'synthetic-release',
  timestamp: '2026-11-06T10:00:00.000Z',
  durationMs: 1250,
};

/** Records what a phone sent, and answers the counters that moved. */
const report = (events: readonly unknown[]) =>
  Effect.gen(function* () {
    const batch = yield* Schema.decodeUnknownEffect(mobileEventBatchSchema)({ events });
    const mobile = yield* MobileEvents;
    yield* mobile.record(batch.events as readonly MobileEvent[]);
    return yield* Metric.snapshot;
  }).pipe(
    Effect.provide(MobileEventsLive.pipe(Layer.provide([Rows, Runtime]))),
    Effect.provideService(Metric.MetricRegistry, new Map()),
  );

beforeEach(() => {
  written.length = 0;
  failing = false;
});

const check = <E>(name: string, test: Effect.Effect<void, E>) => it(name, () => Effect.runPromise(test));

describe('an event of the app', () => {
  check(
    'is one row in Analytics Engine, and one more on its counter',
    Effect.gen(function* () {
      const metrics = yield* report([event]);
      expect(written).toEqual([
        { indexes: ['ios'], blobs: ['screen', 'meal', 'success', 'ios', 'synthetic-release'], doubles: [1, 1250] },
      ]);
      expect(metrics).toContainEqual(
        expect.objectContaining({
          id: 'gloups_mobile_events_total',
          attributes: { platform: 'ios', name: 'screen', operation: 'meal', outcome: 'success' },
        }),
      );
      expect(metrics).toContainEqual(expect.objectContaining({ id: 'gloups_mobile_duration_seconds' }));
    }),
  );

  check(
    'stores nothing beyond the listed columns',
    Effect.gen(function* () {
      yield* report([{ ...event, weightKg: 71.37, note: 'une pomme', userId: 'synthetic-person' }]);
      expect(Bun.inspect(written)).not.toMatch(/71\.37|pomme|synthetic-person/);
    }),
  );

  check(
    'that cannot be stored is counted as lost, and fails nothing',
    Effect.gen(function* () {
      failing = true;
      const metrics = yield* report([{ ...event, count: 3 }]);
      const lost = Arr.findFirst(metrics, ({ id }) => id === 'gloups_mobile_telemetry_dropped_total');
      expect(Option.getOrThrow(lost)).toMatchObject({ attributes: { platform: 'ios' }, state: { count: 3 } });
    }),
  );
});
