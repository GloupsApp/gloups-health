import type { Gunzip, Gzip } from 'node:zlib';
import { Effect, Stream } from 'effect';

/**
 * Passes bytes through a zlib transform as they arrive, so a file of any size
 * is never held whole. The transform's own backpressure paces the reading: a
 * chunk is only taken once the one before it has gone through. A corrupt
 * archive is a defect, as it was when the scripts used Node's pipeline.
 */
export const throughZlib =
  (make: () => Gzip | Gunzip) =>
  <E, R>(input: Stream.Stream<Uint8Array, E, R>): Stream.Stream<Uint8Array, E, R> =>
    Stream.unwrap(
      Effect.sync(make).pipe(
        Effect.map((transform) => {
          const feed = Stream.runForEach(input, (chunk) =>
            Effect.callback<void>((resume) => {
              transform.write(chunk, () => resume(Effect.void));
            }),
          ).pipe(
            Effect.andThen(Effect.sync(() => transform.end())),
            Effect.onError(() => Effect.sync(() => transform.destroy())),
          );
          const output = Stream.fromAsyncIterable(transform as AsyncIterable<Uint8Array>, (cause) => cause).pipe(
            Stream.orDie,
          );
          return Stream.merge(output, Stream.fromEffectDrain(feed));
        }),
      ),
    );
