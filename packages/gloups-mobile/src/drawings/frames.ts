import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

/**
 * The time of each frame the phone draws, in milliseconds since it started.
 * A phone too busy to follow gets the last one only.
 */
export const frames: Stream.Stream<number> = Stream.callback<number>(
  (queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const next = { id: 0 };
        const tick = (at: number) => {
          Queue.offerUnsafe(queue, at);
          next.id = requestAnimationFrame(tick);
        };
        next.id = requestAnimationFrame(tick);

        return next;
      }),
      (next) =>
        Effect.sync(() => {
          cancelAnimationFrame(next.id);
        })
    ),
  { bufferSize: 1, strategy: "sliding" }
);
