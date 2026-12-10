import { Cause, Context, Deferred, Effect, Fiber, Queue, Scope, Stream } from 'effect';
import { HttpServerResponse } from 'effect/http';
import { recordFailure } from '../observability/operations';

export class EventProducerScope extends Context.Service<EventProducerScope, Scope.Scope>()(
  'gloups/ai/EventProducerScope',
) {}

/**
 * Keeps the runtime alive until a producer that outlived its response settles.
 * A long-lived Bun server needs nothing; a Worker hands it to `waitUntil`.
 */
export const KeepProducerAlive = Context.Reference<(work: Effect.Effect<void>) => Effect.Effect<void>>(
  'gloups/ai/KeepProducerAlive',
  { defaultValue: () => () => Effect.void },
);

type Send = (frame: string) => Effect.Effect<void>;

interface EventStreamOptions {
  readonly preflight?: 'forward' | 'skip';
  readonly heartbeat?: string;
  readonly onError?: (error: unknown) => string;
}

const encoder = new TextEncoder();

export function event(name: string, data: unknown): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function typedEvent(value: { type: string }): string {
  return event(value.type, value);
}

export function eventStream<E>(
  run: (send: Send) => Effect.Effect<void, E>,
  options: EventStreamOptions = {},
): Effect.Effect<HttpServerResponse.HttpServerResponse, E, Scope.Scope | EventProducerScope> {
  return Effect.gen(function* () {
    const producerScope = yield* EventProducerScope;
    const queue = yield* Queue.bounded<string, Cause.Done>(16);
    const ready = yield* Deferred.make<void, E>();
    const disconnected = yield* Deferred.make<void>();
    yield* Effect.addFinalizer(() => Deferred.succeed(disconnected, undefined).pipe(Effect.asVoid));

    const offer: Send = (frame) =>
      Effect.gen(function* () {
        if (yield* Deferred.isDone(disconnected)) return;
        yield* Queue.offer(queue, frame).pipe(Effect.raceFirst(Deferred.await(disconnected)));
      });

    const send: Send = (frame) =>
      Effect.gen(function* () {
        if (options.preflight !== undefined && !(yield* Deferred.isDone(ready))) {
          if (options.preflight === 'forward') yield* offer(frame);
          yield* Deferred.succeed(ready, undefined);
          return;
        }

        yield* offer(frame);
      });

    const producer = Effect.suspend(() => run(send)).pipe(
      Effect.tap(() => Deferred.succeed(ready, undefined)),
      Effect.catchCause((cause) =>
        Effect.gen(function* () {
          if (options.preflight !== undefined && !(yield* Deferred.isDone(ready))) {
            yield* Deferred.failCause(ready, cause);
            return;
          }
          if (Cause.hasInterruptsOnly(cause)) return;
          yield* Effect.logError('Event stream failed');
          yield* recordFailure('event-stream', cause);
          yield* offer(event('error', { code: options.onError?.(Cause.squash(cause)) ?? 'stream_failed' }));
        }),
      ),
      Effect.ensuring(Queue.end(queue)),
    );

    // Finish admitted work after a client leaves, within the server's lifetime.
    const fiber = yield* Effect.forkIn(producer, producerScope);
    yield* (yield* KeepProducerAlive)(Fiber.await(fiber).pipe(Effect.asVoid));
    if (options.preflight !== undefined) yield* Deferred.await(ready);

    const frames = Stream.fromQueue(queue);
    const body =
      options.heartbeat === undefined
        ? frames
        : Stream.merge(
            frames,
            Stream.tick('15 seconds').pipe(
              Stream.drop(1),
              Stream.map(() => `: ${options.heartbeat}\n\n`),
            ),
            { haltStrategy: 'left' },
          );
    return HttpServerResponse.stream(Stream.map(body, (frame) => encoder.encode(frame)), {
      headers: {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
      },
    });
  });
}
