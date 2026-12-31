import * as Animation from "@effect/ui-native/kit/Animation";
import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { theme } from "#kit/theme";
import * as Svg from "#native/Svg";

import { linear } from "./easing.ts";
import { SILENT } from "./silent.ts";

const GLOUP =
  "M86 23C108 12 123 36 143 50C171 68 192 73 219 70C247 66 263 62 281 65C301 69 317 81 322 102C334 151 311 200 272 233C232 269 173 290 121 287C68 285 29 263 15 227C3 197 4 156 17 119C29 78 55 38 86 23ZM114 119C149 112 202 96 243 104C265 108 277 115 277 132C275 155 254 170 227 177C199 186 164 185 141 177C122 171 110 171 105 177C98 188 109 199 123 211C132 220 133 229 124 229C102 229 82 220 64 205C41 185 43 159 58 145C71 132 93 123 114 119Z";

interface Pose {
  /** How long it takes to get there, in milliseconds. */
  readonly duration: number;
  /** How far down, in points of a mark of 46. */
  readonly y: number;
  readonly wide: number;
  readonly tall: number;
}

const STANDS: Pose = { duration: 275, tall: 1, wide: 1, y: 0 };

/** Squash, leap, land, settle. */
const HOP: readonly Pose[] = [
  { duration: 165, tall: 0.88, wide: 1.1, y: 0 },
  { duration: 275, tall: 1.08, wide: 0.94, y: -6 },
  { duration: 242, tall: 0.92, wide: 1.08, y: 0 },
  { duration: 143, tall: 1.02, wide: 0.98, y: 0 },
];

/** The Gloup stands on the floor: what it loses in height, its top loses. */
const stance = ({ tall, wide, y }: Pose, size: number) => ({
  transform: [
    { translateY: (y * size) / 46 + (size * (1 - tall)) / 2 },
    { scaleX: wide },
    { scaleY: tall },
  ],
});

const Message = UiSchema.TaggedEnum({ Posed: {} });

/**
 * The Gloup, the coach's face. With `enter` it hops once as it appears, never
 * again; everywhere else it holds still.
 */
export const GloupMark = Native.component({
  name: "GloupMark",
  props: Schema.Struct({ size: Schema.Finite, enter: Schema.Boolean }),
  model: Schema.Struct({ pose: Schema.Int }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => ({ pose: 0 }),
  update: { Posed: ($) => $.evolve({ pose: (pose) => pose + 1 }) },
  view: (h, { pose }) => {
    const { enter, size } = h.props;
    const { reduceMotion, scheme } = h.reads.app;
    const next = HOP[pose] ?? STANDS;

    const mark = Svg.Svg({
      height: size,
      viewBox: [0, 0, 336, 310],
      width: size,
    }).children(
      Svg.Path.props({
        d: GLOUP,
        fill: theme(scheme).color.ink,
        fillRule: "evenodd",
      })
    );

    return h.view
      .props(SILENT)
      .style({ height: size, width: size })
      .children(
        enter && !reduceMotion
          ? h.view
              .key("hops")
              .on("animationEnd", () =>
                pose < HOP.length ? Message.Posed() : undefined
              )
              .pipe(
                Animation.style(
                  stance(next, size),
                  Animation.timing({
                    delay: pose === 0 ? 250 : 0,
                    duration: next.duration,
                    easing: linear,
                  }),
                  stance(STANDS, size)
                )
              )
              .children(mark)
          : mark.key("stands")
      );
  },
});
