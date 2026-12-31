import * as Animation from "@effect/ui-native/kit/Animation";
import * as Css from "@effect/ui-native/kit/Css";
import * as Native from "@effect/ui-native/Native";
import { ring } from "@gloups/ui/tokens";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Subscription from "effect/ui/Subscription";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";
import * as Svg from "#native/Svg";

import { easeInOut, easeOut } from "./easing.ts";
import { SILENT } from "./silent.ts";

const Measured = { Measured: { width: Schema.Finite } };

/** Between two steps, the bar goes this far toward the next one. */
const CREEP = 0.85;

const stepOf = (done: number, total: number) => Math.min(1, done / total);

const LoaderMessage = UiSchema.TaggedEnum({
  ...Measured,
  /** The answer has one more step, or starts again. */
  Stepped: {},
  /** The bar shows the steps there are. */
  Reached: {},
  NextLine: {},
});

/**
 * The wait for an answer, in one card: a line that changes every few seconds,
 * and a bar that says how far along it is. Between two steps the bar creeps
 * toward the next one on its own, so a long wait never looks stuck; it never
 * reaches a step the answer has not.
 */
export const CookingLoader = Native.component({
  name: "CookingLoader",
  props: Schema.Struct({
    /** What is being done, in turn. One line alone stays. */
    lines: Schema.NonEmptyArray(Schema.String),
    /** Said beside it: "3 meals of 10". */
    caption: Schema.optionalKey(Schema.String),
    /** The steps already written, out of `total`. */
    done: Schema.Finite,
    total: Schema.Finite,
    /** How long a step usually takes, in milliseconds. */
    stepMs: Schema.Finite,
  }),
  model: Schema.Struct({
    line: Schema.Int,
    width: Schema.Finite,
    creeps: Schema.Boolean,
  }),
  message: LoaderMessage,
  reads: { app: Ambient },
}).make({
  init: ($) => ({ creeps: $.props.done === 0, line: 0, width: 0 }),
  onPropsChange: ({ done, total }, before) =>
    stepOf(done, total) === stepOf(before.done, before.total)
      ? undefined
      : LoaderMessage.Stepped(),
  update: {
    Measured: ($, { width }) => $.evolve({ width }),
    NextLine: ($) => $.evolve({ line: (line) => line + 1 }),
    Reached: ($) => $.evolve({ creeps: true }),
    Stepped: ($) => $.evolve({ creeps: false }),
  },
  subscriptions: ({ props }) => [
    props.lines.length > 1 &&
      Subscription.make(
        "lines",
        Stream.tick("2600 millis").pipe(
          Stream.drop(1),
          Stream.map(() => LoaderMessage.NextLine())
        )
      ),
  ],
  view: (h, { creeps, line, width }) => {
    const { caption, done, lines, stepMs, total } = h.props;
    const { reduceMotion, scheme } = h.reads.app;
    const { color, radius, space } = theme(scheme);
    const at = (step: number) => ({
      transform: [{ translateX: (stepOf(step, total) - 1) * width }],
    });

    const filled = reduceMotion
      ? Animation.style(at(done + CREEP), Animation.immediate)
      : Animation.style(
          at(creeps ? done + CREEP : done),
          creeps
            ? Animation.timing({ duration: stepMs, easing: easeOut(3) })
            : Animation.timing({ duration: 400, easing: easeInOut }),
          at(0)
        );

    return h.view
      .style({
        backgroundColor: color.card,
        borderCurve: "continuous",
        borderRadius: radius.card,
        gap: 10,
        paddingHorizontal: space.lg,
        paddingVertical: 14,
      })
      .children(
        h.view
          .style({ alignItems: "baseline", flexDirection: "row", gap: 8 })
          .children(
            Text(h, "label")
              .prop("numberOfLines", 1)
              .style({ flex: 1 })
              .children(`${lines[line % lines.length] ?? lines[0]}...`),
            caption !== undefined &&
              Text(h, "caption", "inkSecondary").children(caption)
          ),
        h.view
          .props(SILENT)
          .style({
            backgroundColor: color.track,
            borderRadius: 2,
            height: 4,
            overflow: "hidden",
          })
          .on("layout", ({ layout }) =>
            LoaderMessage.Measured({ width: layout.width })
          )
          .children(
            width > 0 &&
              h.view
                .style({
                  backgroundColor: color.accent,
                  borderRadius: 2,
                  height: 4,
                  width,
                })
                .on("animationEnd", () => LoaderMessage.Reached())
                .pipe(filled)
          )
      );
  },
});

/** A curve from 0 to 1 over and over, on the driver alone. */
const forever = (duration: number, easing: (at: number) => number) => ({
  config: {
    ...Animation.timing({ duration, easing }).config,
    iterations: -1,
  },
});

/** Hides what goes round until `ms` have passed, and starts it then. */
const later = (ms: number) =>
  Animation.style(
    { opacity: 1 },
    Animation.timing({ delay: ms, duration: 0 }),
    { opacity: 0 }
  );

/** Moves what goes round so that it is at its start after `ms`. */
const shifted =
  (duration: number, ms: number, easing: (at: number) => number) =>
  (at: number) =>
    easing((at + 1 - ((ms / duration) % 1)) % 1);

const STEAM = 1800;
const SWEEP = 1500;

/** One wisp of steam: it rises, sways and fades, over and over. */
const steam = <Msg>(
  h: Native.H<Msg>,
  { color, delay, left }: Record<"delay" | "left", number> & { color: string }
) => {
  const rises = (path: (rise: number) => number) =>
    forever(
      STEAM,
      shifted(STEAM, delay, (at) => path(easeOut(2)(at)))
    );

  return h.view
    .style({ left, position: "absolute", top: 22 })
    .pipe(
      later(delay),
      Animation.style(
        { transform: [{ translateY: -34 }] },
        rises((rise) => rise),
        { transform: [{ translateY: 0 }] }
      )
    )
    .children(
      h.view
        .pipe(
          Animation.style(
            { opacity: 1 },
            rises((rise) => (rise < 0.2 ? rise * 4 : 0.8 * (1 - rise))),
            { opacity: 0 }
          ),
          Animation.style(
            { transform: [{ translateX: 4 }] },
            rises((rise) => Math.sin(rise * 6)),
            { transform: [{ translateX: 0 }] }
          )
        )
        .children(
          Svg.Svg({ height: 22, viewBox: [0, 0, 12, 22], width: 12 }).children(
            Svg.Path.props({
              d: "M6 21c-4-4 4-7 0-11s4-6 0-9",
              fill: "none",
              stroke: color,
              strokeLinecap: "round",
              strokeWidth: 2.2,
            })
          )
        )
    );
};

const SHEEN = Css.backgroundImage(
  `linear-gradient(90deg, ${ring.arcEnd}00, ${ring.arcEnd}29, ${ring.arcEnd}00)`
);

const RowMessage = UiSchema.TaggedEnum(Measured);

/**
 * A row still cooking, in the place the answer will take in a grouped card: a
 * warm sheen sweeps across it, and steam rises from its thumbnail.
 */
export const CookingRow = Native.component({
  name: "CookingRow",
  props: Schema.Struct({
    /** What the row will be: "Evening", "Dish 2". */
    label: Schema.optionalKey(Schema.String),
    /** What a screen reader says of the row. */
    spoken: Schema.String,
    /** How many lines of text it stands for, under its title. */
    lines: Schema.Int,
    /** In milliseconds, so that rows in a column do not pulse as one. */
    delay: Schema.Finite,
    /** The side of the thumbnail, as in the rows it stands for. */
    size: Schema.Finite,
  }),
  model: Schema.Struct({ width: Schema.Finite }),
  message: RowMessage,
  reads: { app: Ambient },
}).make({
  init: () => ({ width: 0 }),
  update: { Measured: ($, { width }) => $.evolve({ width }) },
  view: (h, { width }) => {
    const { delay, label, lines, size, spoken } = h.props;
    const { reduceMotion, scheme } = h.reads.app;
    const { color, space } = theme(scheme);
    const bar = h.view.style({
      backgroundColor: color.surface,
      borderRadius: 5,
      height: 10,
    });

    return h.view
      .props({ accessibilityLabel: spoken, accessible: true })
      .style({
        alignItems: "center",
        flexDirection: "row",
        gap: space.md,
        overflow: "hidden",
        paddingHorizontal: space.lg,
        paddingVertical: 10,
      })
      .on("layout", ({ layout }) =>
        RowMessage.Measured({ width: layout.width })
      )
      .children(
        h.view
          .style({
            backgroundColor: color.surface,
            borderRadius: 10,
            height: size,
            overflow: "hidden",
            width: size,
          })
          .children(
            !reduceMotion && [
              steam(h, {
                color: color.inkTertiary,
                delay,
                left: size / 2 - 12,
              }),
              steam(h, {
                color: color.inkTertiary,
                delay: delay + 700,
                left: size / 2 + 1,
              }),
            ]
          ),
        h.view.style({ flex: 1, gap: 7 }).children(
          label !== undefined &&
            Text(h, "caption", "inkSecondary").children(label),
          bar.style({ height: 12, width: "68%" }),
          Arr.makeBy(lines, (index) =>
            bar.style({ width: index === lines - 1 ? "42%" : "84%" })
          )
        ),
        width > 0 &&
          !reduceMotion &&
          h.view
            .key(`sheen ${width}`)
            .prop("pointerEvents", "none")
            .style({
              backgroundImage: SHEEN,
              bottom: 0,
              left: 0,
              position: "absolute",
              top: 0,
              width,
            })
            .pipe(
              later(delay),
              Animation.style(
                { transform: [{ translateX: width }] },
                forever(SWEEP, shifted(SWEEP, delay, easeInOut)),
                { transform: [{ translateX: -width }] }
              )
            )
      );
  },
});
