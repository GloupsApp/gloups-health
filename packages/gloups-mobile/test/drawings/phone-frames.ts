import * as Effect from "effect/Effect";
import { TestHost } from "effect/ui/testing";
import { vi } from "vitest";

/**
 * Replaces the frames of the phone, which Node has none of, by ones a test
 * asks for. Anything that draws a ring needs it: `const phone = framesByHand()`.
 */
export const framesByHand = () => {
  const waiting = new Map<number, (at: number) => void>();
  let last = 0;

  vi.stubGlobal("requestAnimationFrame", (run: (at: number) => void) => {
    last += 1;
    waiting.set(last, run);

    return last;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    waiting.delete(id);
  });

  return {
    /** Draws the frame at this time, in milliseconds. */
    frame: (at: number) =>
      Effect.andThen(
        Effect.sync(() => {
          const due = [...waiting.values()];
          waiting.clear();
          for (const run of due) {
            run(at);
          }
        }),
        TestHost.settle
      ),
    /** Whether something waits for the next one. */
    isAsked: () => waiting.size > 0,
  };
};
