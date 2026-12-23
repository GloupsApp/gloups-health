import * as Native from "@effect/ui-native/Native";
import type { Language } from "@gloups/domain/rules/language";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatDecimal } from "#i18n/format";

import { theme } from "./theme.ts";

const Message = UiSchema.TaggedEnum({
  ChangedValue: {},
  Left: { text: Schema.String },
  Settled: { figure: Schema.Finite },
  Typed: { text: Schema.String },
});

export const NumberFieldEvents = UiSchema.TaggedEnum({
  Changed: { value: Schema.Finite },
});

const Settle = Command.make(
  "NumberField.settle",
  { args: { figure: Schema.Finite }, mode: "switch" },
  ({ figure }) =>
    Effect.as(Effect.sleep("500 millis"), Message.Settled({ figure }))
);

/** People type a comma or a point, whichever their keyboard has. */
const read = (text: string): number => Number(Str.replace(",", ".")(text));

const write = (value: number | null, language: Language): string =>
  value === null ? "" : formatDecimal(value, language);

/**
 * A field for a figure above zero. The letters live here and only a settled
 * figure leaves: "72," on its way to 72,5 stays on screen, and the page is not
 * drawn again at every key. The caller draws the input:
 *
 *   NumberField(h, {
 *     key: "weight",
 *     props: { value },
 *     onEmit: { Changed: ({ value }) => Message.Weighed({ value }) },
 *     view: ({ input }) =>
 *       input(h.input.prop("accessibilityLabel", label).style(style)),
 *   })
 */
export const NumberField = Native.component({
  name: "NumberField",
  props: Schema.Struct({
    /** Null while nothing is chosen: the field shows its placeholder. */
    value: Schema.NullOr(Schema.Finite),
  }),
  model: Schema.Struct({
    /** What was typed. Null while the field shows its value. */
    text: Schema.NullOr(Schema.String),
  }),
  message: Message,
  events: NumberFieldEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ text: null }),
  onPropsChange: ({ value }, before) =>
    value === before.value ? undefined : Message.ChangedValue(),
  update: {
    // Set from elsewhere, such as a button that offers a figure, it takes the
    // place of the letters, and of the figure they were about to be. Set from
    // here, the letters already say it.
    ChangedValue: ($) =>
      $.model.text !== null && read($.model.text) === $.props.value
        ? $.model
        : $.evolve({ text: null }).run(Command.interrupt(Settle)),
    Left: ($, { text }) => {
      const figure = read(text);
      const left = $.run(Command.interrupt(Settle));

      return figure > 0 && figure !== $.props.value
        ? left
            .evolve({ text })
            .emit(NumberFieldEvents.Changed({ value: figure }))
        : left.evolve({ text: null });
    },
    Settled: ($, { figure }) =>
      $.emit(NumberFieldEvents.Changed({ value: figure })),
    Typed: ($, { text }) => {
      const figure = read(text);

      return $.evolve({ text }).run(
        figure > 0 && figure !== $.props.value
          ? Settle.make({ figure })
          : Command.interrupt(Settle)
      );
    },
  },
  parts: (p, { text }) => ({
    input: p.part("input", (input) =>
      input
        .value(text ?? write(p.props.value, p.reads.app.language))
        .props({
          keyboardType: "decimal-pad",
          placeholderTextColor: theme(p.reads.app.scheme).color.inkTertiary,
          selectTextOnFocus: true,
        })
        // iOS draws the text of a field low under a line height.
        .forward((field) => field.prop("lineHeight", undefined))
        .on("input", ({ value }) => Message.Typed({ text: value }))
        .on("endEditing", ({ value }) => Message.Left({ text: value }))
    ),
  }),
});
