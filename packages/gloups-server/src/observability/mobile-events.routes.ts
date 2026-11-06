import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../http/api';
import { MobileEventSink, recordMobileEvents } from './mobile-events';

export const mobileEventsRoutes = HttpApiBuilder.group(
  GloupsApi,
  'telemetry',
  Effect.fnUntraced(function* (handlers) {
    const sink = yield* MobileEventSink;
    return handlers.handle('mobile', ({ payload }) =>
      recordMobileEvents(payload.events).pipe(
        Effect.provideService(MobileEventSink, sink),
        Effect.as({ accepted: payload.events.length }),
      ),
    );
  }),
);
