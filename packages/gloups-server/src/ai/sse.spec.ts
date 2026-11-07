import { describe, expect, it } from 'bun:test';
import { Deferred, type Duration, Effect, Fiber, Layer, type Scope, Stream } from 'effect';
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
      Stream.runCollect(Stream.map(Stream.orDie(response.body.stream), (bytes) => utf8.decode(bytes))),
    );
    yield* TestClock.adjust(wait);
    yield* Deferred.succeed(answered, undefined);
    return (yield* Fiber.join(reader)).join('');
  });

const run = <A, E>(program: Effect.Effect<A, E, EventProducerScope | Scope.Scope>) =>
  Effect.runPromise(
    program.pipe(
      Effect.provide(Layer.merge(Layer.effect(EventProducerScope, Effect.scope), TestClock.layer())),
      Effect.scoped,
    ),
  );

describe('an event stream', () => {
  it('keeps the connection alive while the model is silent', async () => {
    const body = await run(readAfter('31 seconds', 'still cooking'));

    expect(body).toBe(': still cooking\n\n: still cooking\n\nevent: done\ndata: {"ok":true}\n\n');
  });

  it('ends with its last frame, though the heartbeat would tick forever', async () => {
    const body = await run(readAfter('1 second', 'still cooking'));

    expect(body).toBe('event: done\ndata: {"ok":true}\n\n');
  });

  it('stays quiet when no heartbeat was asked for', async () => {
    const body = await run(readAfter('31 seconds'));

    expect(body).toBe('event: done\ndata: {"ok":true}\n\n');
  });
});
