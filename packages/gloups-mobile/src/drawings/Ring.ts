import * as Animation from "@effect/ui-native/kit/Animation";
import * as Native from "@effect/ui-native/Native";
import { ring as C } from "@gloups/ui/tokens";
import * as Arr from "effect/Array";
import * as Equal from "effect/Equal";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Subscription from "effect/ui/Subscription";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import * as Svg from "#native/Svg";

import { easeInOut } from "./easing.ts";
import { frames } from "./frames.ts";
import {
  Arcs,
  arcsAt,
  arcsOf,
  CENTRE,
  dash,
  DAY,
  HALO,
  MOVEMENT,
  NONE,
  pointAt,
  RingProps,
  SIZE,
} from "./ring-arcs.ts";
import { SILENT } from "./silent.ts";

const Message = UiSchema.TaggedEnum({
  Changed: { cheered: Schema.Boolean },
  Ticked: { at: Schema.Finite },
  Beat: {},
});

const Model = Schema.Struct({
  from: Arcs,
  shown: Arcs,
  to: Arcs,
  /** The time of the first frame since they left. */
  since: Schema.NullOr(Schema.Finite),
  /** What is left of the pulse: up, down, up, down. */
  beats: Schema.Int,
});

const BEATS = 4;
const UP = Animation.style(
  { opacity: 0.4 },
  Animation.timing({ duration: 380, easing: easeInOut })
);
const DOWN = Animation.style(
  { opacity: 0 },
  Animation.timing({ duration: 520, easing: easeInOut })
);

/** A notch waits for the arc to pass it. */
const appears = Animation.timing({
  delay: 900,
  duration: 200,
  easing: easeInOut,
});

const NOTCH = 5;
const BOLT = 14;

/** Marks where the movement ring starts, over the ends of both its laps. */
const bolt = <Msg>(h: Native.H<Msg>, dim: boolean) =>
  h.view
    .style({
      alignItems: "center",
      backgroundColor: C.positive,
      borderRadius: BOLT / 2,
      height: BOLT,
      justifyContent: "center",
      left: CENTRE - BOLT / 2,
      opacity: dim ? 0.45 : 1,
      position: "absolute",
      top: CENTRE - MOVEMENT.r - BOLT / 2,
      width: BOLT,
    })
    .children(
      Svg.Svg({ height: 9, viewBox: [0, 0, 24, 24], width: 9 }).children(
        Svg.Path.props({ d: "M13 3 5 14h6l-1 7 8-11h-6z", fill: C.cardDeep })
      )
    );

const circle = Svg.Circle.props({
  cx: CENTRE,
  cy: CENTRE,
  fill: "none",
  strokeLinecap: "round",
});

const arc = (
  key: keyof Arcs,
  { r, strokeWidth }: typeof DAY,
  stroke: string,
  length: number,
  start = 0
) =>
  length > 0 &&
  circle.key(key).props({ r, stroke, strokeWidth, ...dash(r, start, length) });

const DEFS = Svg.Defs.children(
  Svg.LinearGradient.props({
    id: "day",
    stops: [
      [0, C.arcStart],
      [1, C.arcEnd],
    ],
    // The box of the day's circle, so the gradient turns with the ring.
    x1: CENTRE - DAY.r,
    x2: CENTRE + DAY.r,
    y1: CENTRE - DAY.r,
    y2: CENTRE + DAY.r,
  })
);

/** The ring, for someone whose phone is `still` or not. */
const Dial = Native.component({
  name: "RingDial",
  props: Schema.Struct({ ...RingProps.fields, still: Schema.Boolean }),
  model: Model,
  message: Message,
}).make({
  init: ({ props }) => {
    const to = arcsOf(props);

    return {
      beats: 0,
      from: NONE,
      shown: props.still ? to : NONE,
      since: null,
      to,
    };
  },
  onPropsChange: ({ cheer }, before) =>
    Message.Changed({ cheered: cheer > before.cheer }),
  update: {
    Beat: ($) => $.evolve({ beats: (left) => Math.max(0, left - 1) }),
    Changed: ($, { cheered }) => {
      const to = arcsOf($.props);

      if ($.props.still) {
        return $.evolve({ beats: 0, shown: to, to });
      }

      const next = $.evolve({ beats: (left) => (cheered ? BEATS : left) });

      // Another notch must not send the arcs off again.
      return Equal.equals(to, $.model.to)
        ? next
        : next.evolve({ from: $.model.shown, since: null, to });
    },
    Ticked: ($, { at }) => {
      const { from, since, to } = $.model;
      const start = since ?? at;

      return $.evolve({ shown: arcsAt(from, to, at - start), since: start });
    },
  },
  subscriptions: ({ model: { shown, to } }) => [
    !Equal.equals(shown, to) &&
      Subscription.make(
        "frames",
        Stream.map(frames, (at) => Message.Ticked({ at }))
      ),
  ],
  view: (h, { beats, shown: at }) => {
    const { bonus, moved, notches, past, stale, still } = h.props;

    return h.view
      .props(SILENT)
      .style({ height: SIZE, width: SIZE })
      .children(
        moved !== null &&
          h.view
            .key("pulse")
            .style({
              borderColor: C.positive,
              borderRadius: MOVEMENT.r + 9,
              borderWidth: 18,
              height: 2 * (MOVEMENT.r + 9),
              left: CENTRE - MOVEMENT.r - 9,
              position: "absolute",
              top: CENTRE - MOVEMENT.r - 9,
              width: 2 * (MOVEMENT.r + 9),
            })
            .on("animationEnd", () => Message.Beat())
            .pipe(beats > 0 && beats % 2 === 0 ? UP : DOWN),
        Svg.Svg({ height: SIZE, width: SIZE })
          .key("arcs")
          .children(
            DEFS,
            Svg.G.props({ rotate: [-90, CENTRE, CENTRE] }).children(
              // Keys, or native gives one circle the dashes another had.
              circle.key("track").props({ ...DAY, stroke: C.line }),
              arc("bonus", DAY, C.positive, at.bonus, 1 - at.bonus),
              arc("consumed", DAY, "url(#day)", at.consumed),
              arc(
                "halo",
                HALO,
                past > 0 ? `${C.over}66` : `${C.arcStart}99`,
                at.halo
              ),
              arc("past", HALO, C.over, at.past),
              arc(
                "planned",
                { ...DAY, strokeWidth: 8 },
                `${C.arcStart}73`,
                at.planned,
                at.consumed
              ),
              moved !== null && [
                circle
                  .key("movement track")
                  .props({ ...MOVEMENT, stroke: `${C.positive}2e` }),
                arc(
                  "moved",
                  MOVEMENT,
                  `${C.positive}${stale ? "73" : ""}`,
                  at.moved
                ),
                arc("lap", MOVEMENT, C.lap, at.lap),
              ]
            )
          ),
        Arr.map(notches, (turn, index) => {
          const { x, y } = pointAt(turn);

          return h.view
            .key(`notch ${index}`)
            .style({
              backgroundColor: C.cardDeep,
              borderRadius: NOTCH / 2,
              height: NOTCH,
              left: x - NOTCH / 2,
              position: "absolute",
              top: y - NOTCH / 2,
              width: NOTCH,
            })
            .pipe(
              Animation.style(
                { opacity: 1 },
                appears,
                still ? undefined : { opacity: 0 }
              )
            );
        }),
        moved !== null && bolt(h, stale && bonus === 0).key("bolt")
      );
  },
});

/**
 * The day as a ring, 148 points wide: what was eaten, what is planned, what
 * movement added, and past the budget a halo. It draws no word and says none:
 * lay the figures over it, and give the element around it a label.
 */
export const Ring = Native.component({
  name: "Ring",
  props: RingProps,
  model: Schema.Null,
  message: Schema.Never,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    Dial(h, { props: { ...h.props, still: h.reads.app.reduceMotion } }),
});
