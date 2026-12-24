import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { theme } from "#kit/theme";

const Message = UiSchema.TaggedEnum({
  Typed: { text: Schema.String },
  Left: { text: Schema.String },
});

const DislikesEvents = UiSchema.TaggedEnum({
  Changed: { dislikes: Schema.String },
});

/** The server's own bound. */
const MOST = 200;

/** What someone does not like, in their words: it leaves with the field. */
export const Dislikes = Native.component({
  name: "Dislikes",
  props: Schema.Struct({ saved: Schema.String }),
  model: Schema.Struct({
    /** What was typed. Null while the field shows what is saved. */
    text: Schema.NullOr(Schema.String),
  }),
  message: Message,
  events: DislikesEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ text: null }),
  update: {
    Left: ($, { text }) => {
      const dislikes = Str.trim(text);
      const left = $.evolve({ text: null });

      return dislikes === $.props.saved
        ? left
        : left.emit(DislikesEvents.Changed({ dislikes }));
    },
    Typed: ($, { text }) => $.evolve({ text }),
  },
  view: (h, { text }) => {
    const { language, scheme } = h.reads.app;
    const { color, font, radius, space } = theme(scheme);

    return h.input
      .value(text ?? h.props.saved)
      .placeholder(t(language, "account.kitchen.dislikesPlaceholder"))
      .props({
        accessibilityLabel: t(language, "account.kitchen.dislikes"),
        maxLength: MOST,
        placeholderTextColor: color.inkTertiary,
      })
      .style({
        ...font.body,
        backgroundColor: color.card,
        borderCurve: "continuous",
        borderRadius: radius.card,
        color: color.ink,
        fontSize: 17,
        minHeight: 48,
        paddingHorizontal: space.lg,
        paddingVertical: space.sm,
      })
      .on("input", ({ value }) => Message.Typed({ text: value }))
      .on("endEditing", ({ value }) => Message.Left({ text: value }));
  },
});
