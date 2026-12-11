import { describe, expect, it } from 'bun:test';
import type * as Cloudflare from '@alchemy.run/cloudflare';
import { DateTime, Effect } from 'effect';
import { analyticsEngineMobileEventSinkLayer } from './analytics-engine-mobile-events';
import { MobileEventSink } from './mobile-events';

describe('analytics engine mobile event sink', () => {
  it('writes each anonymous mobile event as a data point', () => {
    const written: Cloudflare.AnalyticsEngine.DataPoint[] = [];
    const dataset = {
      writeDataPoint: (point: Cloudflare.AnalyticsEngine.DataPoint) =>
        Effect.sync(() => {
          written.push(point);
        }),
    } as unknown as Cloudflare.AnalyticsEngine.DatasetClient;

    return Effect.runPromise(
      Effect.gen(function* () {
        const sink = yield* MobileEventSink;
        yield* sink.write([
          {
            timestamp: DateTime.toDateUtc(DateTime.makeUnsafe('2026-12-09T12:00:00.000Z')),
            name: 'http',
            operation: 'meal',
            outcome: 'http_2xx',
            platform: 'ios',
            release: '1.0.0',
            durationMs: 240,
            count: 2,
          },
        ]);
      }).pipe(Effect.provide(analyticsEngineMobileEventSinkLayer(dataset))),
    ).then(() => {
      expect(written).toEqual([
        {
          indexes: ['ios'],
          blobs: ['http', 'meal', 'http_2xx', 'ios', '1.0.0'],
          doubles: [2, 240],
        },
      ]);
    });
  });
});
