import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";

import { Icon } from "./Icon.ts";
import { theme } from "./theme.ts";

const Message = UiSchema.TaggedEnum({
  Settled: { query: Schema.String },
  Typed: { text: Schema.String },
});

export const SearchFieldEvents = UiSchema.TaggedEnum({
  Searched: { query: Schema.String },
});

const Settle = Command.make(
  "SearchField.settle",
  {
    args: { delayMs: Schema.Finite, query: Schema.String },
    mode: "switch",
  },
  ({ delayMs, query }) =>
    Effect.as(Effect.sleep(delayMs), Message.Settled({ query }))
);

/**
 * The letters live here and only a settled word leaves: a page that holds them
 * draws its whole list again on every key.
 */
export const SearchField = Native.component({
  name: "SearchField",
  props: Schema.Struct({
    placeholder: Schema.String,
    autoFocus: Schema.optional(Schema.Boolean),
    /** How long after the last key a word is settled. 300 by default. */
    delayMs: Schema.optional(Schema.Finite),
  }),
  model: Schema.Struct({ text: Schema.String }),
  message: Message,
  events: SearchFieldEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ text: "" }),
  update: {
    Settled: ($, { query }) => $.emit(SearchFieldEvents.Searched({ query })),
    Typed: ($, { text }) => {
      const typed = $.evolve({ text });

      // Nothing to wait for once it is empty: the whole list comes back.
      return text === ""
        ? typed
            .run(Command.interrupt(Settle))
            .emit(SearchFieldEvents.Searched({ query: "" }))
        : typed.run(
            Settle.make({
              delayMs: $.props.delayMs ?? 300,
              query: Str.trim(text),
            })
          );
    },
  },
  view: (h, { text }) => {
    const { color, radius, text: styles } = theme(h.reads.app.scheme);

    return h.view
      .style({
        alignItems: "center",
        backgroundColor: color.surface,
        borderRadius: radius.pill,
        flexDirection: "row",
        gap: 6,
        minHeight: 44,
        paddingHorizontal: 12,
      })
      .children(
        Icon({ color: color.inkSecondary, name: "search", size: 17 }),
        h.input
          .value(text)
          .placeholder(h.props.placeholder)
          .props({
            accessibilityLabel: h.props.placeholder,
            autoCorrect: false,
            autoFocus: h.props.autoFocus,
            clearButtonMode: "while-editing",
            placeholderTextColor: color.inkSecondary,
            returnKeyType: "search",
            role: "searchbox",
          })
          .style({
            ...styles.body,
            color: color.ink,
            flex: 1,
            lineHeight: undefined,
            paddingVertical: 10,
          })
          .on("input", ({ value }) => Message.Typed({ text: value }))
      );
  },
});
