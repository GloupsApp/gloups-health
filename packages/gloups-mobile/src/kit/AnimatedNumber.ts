import * as Native from "@effect/ui-native/Native";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";

import { lasts, springAt } from "./motion.ts";

const Message = UiSchema.TaggedEnum({
  ChangedValue: {},
  Moved: { to: Schema.Finite },
});

/** Each whole number between two figures, when the spring passes it. */
const Run = Command.make(
  "AnimatedNumber.run",
  {
    args: { from: Schema.Finite, to: Schema.Finite },
    mode: "switch",
    stream: true,
  },
  ({ from, to }) =>
    Clock.currentTimeMillis.pipe(
      Effect.map((start) =>
        Stream.fromSchedule(Schedule.spaced("16 millis")).pipe(
          Stream.mapEffect(() => Clock.currentTimeMillis),
          Stream.map((now) => now - start),
          Stream.takeUntil((ms) => ms >= lasts("figure")),
          Stream.map((ms) =>
            ms >= lasts("figure")
              ? to
              : Math.round(from + (to - from) * springAt("figure", ms))
          ),
          Stream.changes,
          Stream.map((at) => Message.Moved({ to: at }))
        )
      ),
      Stream.unwrap
    )
);

/**
 * Runs a figure to its new value. The text is the caller's, so it sits on the
 * baseline of the words beside it, and it alone is drawn again:
 *
 *   AnimatedNumber(h, {
 *     props: { value },
 *     view: ({ shown }) =>
 *       Text(h, "figure")
 *         .prop("accessibilityLabel", formatKcal(value, language))
 *         .children(formatKcal(shown, language)),
 *   })
 *
 * The label is where it is heading: a screen reader has no use for the way.
 */
export const AnimatedNumber = Native.component({
  name: "AnimatedNumber",
  props: Schema.Struct({ value: Schema.Finite }),
  model: Schema.Struct({ shown: Schema.Finite }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: ($) => ({ shown: $.props.value }),
  onPropsChange: ({ value }, before) =>
    value === before.value ? undefined : Message.ChangedValue(),
  update: {
    ChangedValue: ($) =>
      $.reads.app.reduceMotion
        ? $.evolve({ shown: $.props.value }).run(Command.interrupt(Run))
        : $.run(Run.make({ from: $.model.shown, to: $.props.value })),
    Moved: ($, { to }) => $.evolve({ shown: to }),
  },
  parts: (_, { shown }) => ({ shown }),
});
