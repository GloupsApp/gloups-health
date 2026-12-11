import { describe, expect, it } from 'bun:test';
import { Array as Arr, Deferred, type Duration, Effect, Fiber, Layer, type Scope, Stream } from 'effect';
import { TestClock } from 'effect/testing';
import { event, eventStream, EventProducerScope } from './sse';

const utf8 = new TextDecoder();

/** Everything a client reads when the answer takes this long to come. */
const readAfter = (wait: Duration.Input, heartbeat?: string) =>
  Effect.gen(function* () {
    const answered = yield* Deferred.make<void>();
    const response = yield* eventStream(
      (send) => Deferred.await(answered).pipe(Effect.andThen(send(event('done', { ok: true })))),
      { heartbeat },
    );
    if (response.body._tag !== 'Stream') throw new Error('Expected a streamed body');

    const reader = yield* Effect.forkChild(
      response.body.stream.pipe(
        Stream.orDie,
        Stream.map((bytes) => utf8.decode(bytes)),
        Stream.runCollect,
      ),
    );
    yield* TestClock.adjust(wait);
    yield* Deferred.succeed(answered, undefined);
    const frames = yield* Fiber.join(reader);
    return Arr.join(frames, '');
  });

const run = <A, E>(program: Effect.Effect<A, E, EventProducerScope | Scope.Scope>) =>
  Effect.runPromise(
    program.pipe(
      Effect.provide(Layer.merge(Effect.scope.pipe(Layer.effect(EventProducerScope)), TestClock.layer())),
      Effect.scoped,
    ),
  );

describe('an event stream', () => {
  it('keeps the connection alive while the model is silent', () =>
    run(
      Effect.gen(function* () {
        const body = yield* readAfter('31 seconds', 'still cooking');

        expect(body).toBe(': still cooking\n\n: still cooking\n\nevent: done\ndata: {"ok":true}\n\n');
      }),
    ));

  it('ends with its last frame, though the heartbeat would tick forever', () =>
    run(
      Effect.gen(function* () {
        const body = yield* readAfter('1 second', 'still cooking');

        expect(body).toBe('event: done\ndata: {"ok":true}\n\n');
      }),
    ));

  it('stays quiet when no heartbeat was asked for', () =>
    run(
      Effect.gen(function* () {
        const body = yield* readAfter('31 seconds');

        expect(body).toBe('event: done\ndata: {"ok":true}\n\n');
      }),
    ));
});
