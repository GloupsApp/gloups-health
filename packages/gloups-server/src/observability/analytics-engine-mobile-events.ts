import type * as Cloudflare from '@alchemy.run/cloudflare';
import type { MobileEvent } from '@gloups/contracts';
import { type BaseRuntimeContext, RuntimeContext } from 'alchemy/RuntimeContext';
import { Effect, Layer } from 'effect';
import { MobileEventSink, MobileEventsNotStored } from './mobile-events';

const runtimeContext = {} as BaseRuntimeContext;

/**
 * Writes validated anonymous mobile events to Cloudflare Workers Analytics Engine.
 * Every dimension stays within the closed schema contract; no user ids or health
 * data are ever recorded.
 */
export function analyticsEngineMobileEventSinkLayer(dataset: Cloudflare.AnalyticsEngine.DatasetClient) {
  return Layer.succeed(
    MobileEventSink,
    MobileEventSink.of({
      write: (rows: readonly MobileEvent[]) =>
        Effect.forEach(
          rows,
          (event) =>
            dataset.writeDataPoint({
              indexes: [event.platform],
              blobs: [event.name, event.operation, event.outcome, event.platform, event.release],
              doubles: [event.count ?? 1, event.durationMs ?? 0],
            }),
          { discard: true },
        ).pipe(
          Effect.provideService(RuntimeContext, runtimeContext),
          Effect.mapError(() => new MobileEventsNotStored()),
        ),
    }),
  );
}
