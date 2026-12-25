import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { BottomBar } from "#kit/BottomBar";
import { Button } from "#kit/Button";
import { Scroll } from "#kit/Scroll";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";

import { SheetTitle } from "./look.ts";
import { Paragraph } from "./Paragraph.ts";

const Message = UiSchema.TaggedEnum({
  Typed: { text: Schema.String },
  Submitted: { text: Schema.String },
  PressedCancel: {},
});

const CorrectionSheetEvents = UiSchema.TaggedEnum({
  Corrected: { text: Schema.String },
  Cancelled: {},
});

/** The corrections people actually make, in the order they make them. */
const SHORTCUTS = ["bigger", "smaller", "noSauce", "twoServings"] as const;

/**
 * The sentence correction, in the place of the meal. Its page ends above the
 * keyboard, and the button with it: only what is over it scrolls.
 */
export const CorrectionSheet = Native.component({
  name: "CorrectionSheet",
  props: Schema.Struct({
    /** What was written before, when it could not be read. */
    initial: Schema.String,
  }),
  model: Schema.Struct({ text: Schema.String }),
  message: Message,
  events: CorrectionSheetEvents,
  reads: { app: Ambient },
}).make({
  init: ($) => ({ text: $.props.initial }),
  update: {
    PressedCancel: ($) => $.emit(CorrectionSheetEvents.Cancelled()),
    Submitted: ($, { text }) =>
      $.emit(CorrectionSheetEvents.Corrected({ text })),
    Typed: ($, { text }) => $.evolve({ text }),
  },
  view: (h, { text }) => {
    const { language, largeText, scheme } = h.reads.app;
    const { color, font, radius, space } = theme(scheme);
    const written = Str.trim(text);

    // Two by two: easier to aim at than a row running off the edge.
    const shortcuts = h.view
      .key("shortcuts")
      .style({ flexDirection: "row", flexWrap: "wrap", gap: space.sm })
      .children(
        Arr.map(SHORTCUTS, (id) => {
          const says = t(language, `logging.correctionSheet.shortcuts.${id}`);

          return Tap(h, {
            id,
            onPress: Message.Submitted({ text: Str.toLowerCase(says) }),
          })
            .key(id)
            .prop("accessibilityLabel", says)
            .style({
              alignItems: "center",
              backgroundColor: color.surface,
              borderCurve: "continuous",
              borderRadius: radius.tile,
              flexGrow: 1,
              justifyContent: "center",
              minHeight: 44,
              paddingHorizontal: space.sm,
              width: "48%",
            })
            .children(
              Text(h, "label", "inkOnSurface")
                .props({ adjustsFontSizeToFit: true, numberOfLines: 1 })
                .children(says)
            );
        })
      );

    const intro = Text(h, "label", "inkSecondary")
      .key("intro")
      .style(font.body)
      .children(t(language, "logging.correctionSheet.intro"));
    const field = Paragraph(h, {
      label: t(language, "logging.correctionSheet.inputLabel"),
      placeholder: t(language, "logging.correctionSheet.placeholder"),
      value: text,
    })
      .key("field")
      .style({ backgroundColor: color.surface, borderRadius: radius.tile })
      .on("input", ({ value }) => Message.Typed({ text: value }));

    const card = h.view
      .style({
        backgroundColor: color.card,
        borderCurve: "continuous",
        borderRadius: radius.sheet,
        gap: space.md,
        marginHorizontal: space.sm,
        marginTop: space.sm,
        paddingBottom: space.lg,
        paddingHorizontal: space.lg,
        paddingTop: space.sm,
      })
      .children(
        SheetTitle(h, {
          cancel: t(language, "common.cancel"),
          onCancel: Message.PressedCancel(),
          title: t(language, "logging.correctionSheet.title"),
        }),
        // Above the keyboard, large text only leaves room for the field.
        largeText ? [field, intro, shortcuts] : [intro, shortcuts, field],
        Text(h, "caption", "inkSecondary")
          .style({ textAlign: "center" })
          .children(t(language, "logging.correctionSheet.footer"))
      );

    return h.view.style({ flex: 1 }).children(
      Scroll(h, { sheet: true })
        .contentContainerStyle({ paddingBottom: 24, paddingHorizontal: 0 })
        .children(card),
      BottomBar(h).children(
        Button(h, {
          disabled: written.length < 2,
          id: "submit",
          label: t(language, "logging.correctionSheet.submit"),
          onPress: Message.Submitted({ text: written }),
        })
      )
    );
  },
});
