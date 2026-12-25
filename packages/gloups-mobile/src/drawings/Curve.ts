import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { Ambient } from "#ambient/components/Ambient";
import { theme } from "#kit/theme";
import { font } from "#kit/typography";
import * as Svg from "#native/Svg";

import { dotsAt, lineThrough, Point } from "./curve-paths.ts";
import { SILENT } from "./silent.ts";

export const CurveProps = Schema.Struct({
  /** Of the plot, in points. It is as wide as its element. */
  height: Schema.Finite,
  /** A dot each. Keep the array while it is the same, to draw it once. */
  readings: Schema.Array(Point),
  /** The line through what they come to, from the oldest. Keep it too. */
  trend: Schema.Array(Point),
  /** The target, and the road to it from the end of the trend. */
  goal: Schema.NullOr(
    Schema.Struct({
      y: Schema.Finite,
      /** Written on the target's line, such as "72 kg". */
      label: Schema.String,
      /** Where the road arrives, between the earliest and the latest day. */
      x: Schema.Finite,
      earliest: Schema.Finite,
      /** May be past the edge of the plot. */
      latest: Schema.Finite,
    })
  ),
  /**
   * Where the curve is read: at rest on the end of the trend, or under a
   * finger, on a `reading` or on the road `ahead`.
   */
  marker: Schema.NullOr(
    Schema.Struct({
      kind: Schema.Literals(["rest", "reading", "ahead"]),
      ...Point.fields,
    })
  ),
});
export type CurveProps = typeof CurveProps.Type;

type Goal = NonNullable<CurveProps["goal"]>;
type Marker = NonNullable<CurveProps["marker"]>;

const SMALL = { fontSize: 11, lineHeight: 13 };
/** From the baseline of the label down to the bottom of its line. */
const DESCENT = 3;

/** Its own component, so a finger on the curve does not draw a year again. */
const Lines = Native.component({
  name: "CurveLines",
  props: Schema.Struct({
    readings: CurveProps.fields.readings,
    trend: CurveProps.fields.trend,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const round = Svg.Path.props({
      fill: "none",
      stroke: theme(h.reads.app.scheme).color.accent,
      strokeLinecap: "round",
      strokeLinejoin: "round",
    });

    return Svg.G.children(
      round.props({
        d: dotsAt(h.props.readings),
        strokeOpacity: 0.4,
        strokeWidth: 4.4,
      }),
      round.props({ d: lineThrough(h.props.trend), strokeWidth: 2.6 })
    );
  },
});

const road = (from: Point, goal: Goal, tint: string, card: string) => {
  const { earliest, latest, x, y } = goal;
  const fan = lineThrough([from, { x: earliest, y }, { x: latest, y }]);

  return [
    Svg.Path.props({ d: `${fan}Z`, fill: tint, fillOpacity: 0.12 }),
    Svg.Line.key("road").props({
      stroke: tint,
      strokeDasharray: [4, 5],
      strokeLinecap: "round",
      strokeWidth: 2,
      x1: from.x,
      x2: x,
      y1: from.y,
      y2: y,
    }),
    Svg.Circle.props({
      cx: x,
      cy: y,
      fill: card,
      r: 3.5,
      stroke: tint,
      strokeWidth: 2,
    }),
  ];
};

const mark = (
  { kind, x, y }: Marker,
  height: number,
  color: ReturnType<typeof theme>["color"]
) => {
  // Keys, or native leaves on one shape the line or dashes another had.
  const point = Svg.Circle.key(kind).props({ cx: x, cy: y });

  if (kind === "rest") {
    return point.props({
      fill: color.accent,
      r: 5,
      stroke: color.card,
      strokeWidth: 2.5,
    });
  }

  return [
    Svg.Line.key("finger").props({
      stroke: color.inkTertiary,
      strokeWidth: 1,
      x1: x,
      x2: x,
      y1: 0,
      y2: height,
    }),
    kind === "reading"
      ? point.props({ fill: color.accent, r: 4 })
      : point.props({
          fill: color.card,
          r: 4,
          stroke: color.accent,
          strokeWidth: 2,
        }),
  ];
};

/**
 * The weight curve: its dots, its trend, and the road to the target. Every
 * place is given in points of the plot. The words that say what it shows, and
 * the finger that reads it, belong to the element around it.
 */
export const Curve = Native.component({
  name: "Curve",
  props: CurveProps,
  model: Schema.Null,
  message: Schema.Never,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { goal, height, marker, readings, trend } = h.props;
    const { color } = theme(h.reads.app.scheme);
    const tint = color.accent;
    const end = Option.getOrNull(Arr.last(trend));

    return h.view
      .props(SILENT)
      .style({ height, overflow: "hidden" })
      .children(
        goal !== null &&
          h.text
            .key("target")
            .props({ maxFontSizeMultiplier: 1.2, numberOfLines: 1 })
            .style({
              ...font.bodyHeavy,
              ...SMALL,
              bottom:
                height -
                Num.clamp(goal.y - 5, { maximum: height, minimum: 11 }) -
                DESCENT,
              color: color.inkSecondary,
              left: 0,
              position: "absolute",
            })
            .children(goal.label),
        Svg.Svg({ height, width: "100%" })
          .key("plot")
          .children(
            // Android draws again when what a group holds comes and goes, and
            // not when it is what the drawing itself holds.
            Svg.G.children(
              goal !== null &&
                Svg.Line.key("target").props({
                  stroke: color.inkSecondary,
                  strokeDasharray: [2, 4],
                  strokeOpacity: 0.5,
                  strokeWidth: 1,
                  x1: 0,
                  x2: "100%",
                  y1: goal.y,
                  y2: goal.y,
                }),
              goal !== null &&
                end !== null &&
                road(end, goal, tint, color.card),
              Lines(h, { props: { readings, trend } }),
              marker !== null && mark(marker, height, color)
            )
          )
      );
  },
});
