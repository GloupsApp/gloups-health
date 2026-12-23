import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";

import { Ambient } from "#ambient/components/Ambient";
import { theme } from "#kit/theme";
import * as Svg from "#native/Svg";

import { SILENT } from "./silent.ts";

/**
 * A mark out of 100 as a part of a circle, in the colour of its band, or an
 * empty track with `null`. The figure and the label are the caller's.
 */
export const ScoreGauge = Native.component({
  name: "ScoreGauge",
  props: Schema.Struct({
    value: Schema.NullOr(
      Schema.Finite.check(Schema.isBetween({ maximum: 100, minimum: 0 }))
    ),
    color: Schema.String,
    /** The side of the drawing, in points. */
    size: Schema.Finite,
    /** How thick its line is. */
    stroke: Schema.Finite,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { color, size, stroke, value } = h.props;
    const centre = size / 2;
    const r = (size - stroke) / 2;
    const around = 2 * Math.PI * r;
    const circle = Svg.Circle.props({
      cx: centre,
      cy: centre,
      fill: "none",
      r,
      strokeWidth: stroke,
    });

    return Svg.Svg({ height: size, width: size })
      .props(SILENT)
      .children(
        // Android draws again when what a group holds comes and goes, and not
        // when it is what the drawing itself holds.
        Svg.G.children(
          circle.props({ stroke: theme(h.reads.app.scheme).color.track }),
          value !== null &&
            value > 0 &&
            circle.props({
              rotate: [-90, centre, centre],
              stroke: color,
              strokeDasharray: [(around * value) / 100, around],
              strokeLinecap: "round",
            })
        )
      );
  },
});
