import * as Arr from "effect/Array";
import type * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";

import type { benchIn } from "../kit/bench.ts";

interface Moves {
  readonly opacity?: {
    readonly value: number;
    readonly transition: { readonly config: Frames };
  };
  readonly transform?: {
    readonly value: readonly Readonly<Record<string, number>>[];
    readonly transition: { readonly config: Frames };
  };
}

/** Where a movement is at each frame, from its start to its end. */
interface Frames {
  readonly frames: readonly number[];
  /** -1 goes on for ever. */
  readonly iterations: number;
}

/** The frames there are in this many milliseconds. */
export const framesIn = (ms: number): number => Math.round((ms * 60) / 1000);

export const moving = Locator.make("what moves", (root) =>
  Arr.filter(
    Locator.elements(root),
    ({ props }) => props?.["animation"] !== undefined
  )
);

export type Drawn = Effect.Success<ReturnType<ReturnType<typeof benchIn>>>;

/** What the driver is asked of each, from the outside in. */
export const moves = ({ play }: Drawn): readonly Moves[] =>
  Arr.map(
    play.root.all(moving),
    (node) => ("props" in node ? node.props?.["animation"] : {}) as Moves
  );
