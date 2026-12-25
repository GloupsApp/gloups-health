import type * as Native from "@effect/ui-native/Native";

import type { Look } from "./theme.ts";

interface Beside {
  /** For the view that holds the parts. */
  readonly row: Native.ViewStyle;
  /** For the part that takes the room the others leave. */
  readonly fill: Native.ViewStyle;
}

/**
 * The parts of a row side by side, or one over the other in large text, where
 * they would leave each other a few letters a line. Spread it last.
 */
export const beside = <Msg>(h: Look<Msg>): Beside =>
  h.reads.app.largeText
    ? {
        // Stretched, each part has the width of the row to be read on.
        fill: { flex: undefined, flexShrink: 1 },
        row: { alignItems: "stretch", flexDirection: "column" },
      }
    : { fill: { flex: 1 }, row: { flexDirection: "row" } };
