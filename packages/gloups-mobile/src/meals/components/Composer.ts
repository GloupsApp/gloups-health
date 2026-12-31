import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { BottomBar } from "#kit/BottomBar";
import { Button } from "#kit/Button";
import { Icon } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { Tap } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { theme } from "#kit/theme";
import { LARGEST_IN_BAR } from "#kit/typography";

import { Told } from "../log-known.ts";
import { Paragraph } from "./Paragraph.ts";
import { UsualMeals } from "./UsualMeals.ts";

const SUGGESTIONS = ["coffee", "apple", "croissant", "pasta", "wine"] as const;

const Message = UiSchema.TaggedEnum({
  Typed: { text: Schema.String },
  PressedAnalyse: {},
  PressedManual: {},
  LoggedUsual: { told: Told },
});

const ComposerEvents = UiSchema.TaggedEnum({
  /** What was eaten, for the model to read. */
  Described: { text: Schema.String },
  /** The person would rather log it by hand. */
  ByHand: { text: Schema.String },
  Logged: { told: Told },
});

/**
 * Asks what was eaten. It keeps its own letters, so typing draws this and not
 * the sheet, and a suggestion fills the field the same way.
 */
export const Composer = Native.component({
  name: "Composer",
  props: Schema.Struct({
    initial: Schema.String,
    /** A past day: its usual meals would be logged now, so they are left out. */
    past: Schema.Boolean,
    /** The analyses left, beside the one action they are spent on. */
    quota: Schema.String,
    /** Whether the phone could not store the last one. */
    failed: Schema.Boolean,
  }),
  model: Schema.Struct({ text: Schema.String }),
  message: Message,
  events: ComposerEvents,
  reads: { app: Ambient },
}).make({
  init: ($) => ({ text: $.props.initial }),
  update: {
    LoggedUsual: ($, { told }) => $.emit(ComposerEvents.Logged({ told })),
    PressedAnalyse: ($) =>
      $.emit(ComposerEvents.Described({ text: Str.trim($.model.text) })),
    PressedManual: ($) =>
      $.emit(ComposerEvents.ByHand({ text: Str.trim($.model.text) })),
    Typed: ($, { text }) => $.evolve({ text }),
  },
  view: (h, { text }) => {
    const { language, largeText, scheme } = h.reads.app;
    const { color, font, radius, space } = theme(scheme);
    const { failed, past, quota } = h.props;

    const suggestions = h.scroll
      .horizontal()
      .props({
        keyboardShouldPersistTaps: "handled",
        showsHorizontalScrollIndicator: false,
      })
      .style({ flexGrow: 0, marginHorizontal: -space.screen })
      .contentContainerStyle({
        gap: space.sm,
        paddingHorizontal: space.screen,
      })
      .children(
        Arr.map(SUGGESTIONS, (id) => {
          const says = t(language, `logging.log.suggestions.${id}`);

          return Tap(h, {
            hitSlop: 4,
            id,
            onPress: Message.Typed({ text: says }),
          })
            .key(id)
            .style({
              backgroundColor: color.card,
              borderRadius: radius.pill,
              justifyContent: "center",
              minHeight: 36,
              paddingHorizontal: 14,
            })
            .children(Text(h, "label").style(font.body).children(says));
        })
      );

    const manual = Tap(h, { id: "manual", onPress: Message.PressedManual() })
      .style({
        alignItems: "center",
        backgroundColor: color.card,
        borderCurve: "continuous",
        borderRadius: radius.card,
        flexDirection: "row",
        gap: 10,
        minHeight: 48,
        paddingHorizontal: space.lg,
      })
      .children(
        Icon({ color: color.accentText, name: "pencil", size: 17 }),
        Text(h, "body")
          .style({ flex: 1 })
          .children(t(language, "logging.log.manual")),
        Icon({
          color: color.inkTertiary,
          name: "chevron",
          size: 13,
          weight: "bold",
        })
      );

    return h.view.style({ flex: 1 }).children(
      Scroll(h, { sheet: true })
        .contentContainerStyle({
          gap: space.xl,
          paddingBottom: 24,
          paddingTop: space.sm,
        })
        .children(
          h.view.style({ gap: space.md }).children(
            // In large text it would push the field under the keyboard, which is
            // open from the start; the field says the same of itself.
            !largeText &&
              Heading(h, "heading").children(
                t(language, "logging.log.question")
              ),
            Paragraph(h, {
              label: t(language, "logging.log.inputLabel"),
              placeholder: t(language, "logging.log.placeholder"),
              value: text,
            })
              .style({
                backgroundColor: color.card,
                borderRadius: 18,
                paddingBottom: 14,
                paddingHorizontal: space.lg,
                paddingTop: 14,
              })
              .on("input", ({ value }) => Message.Typed({ text: value })),
            suggestions
          ),
          !past &&
            UsualMeals(h, {
              onEmit: { Logged: ({ told }) => Message.LoggedUsual({ told }) },
              props: { as: "group" },
            }),
          manual,
          failed &&
            Text(h, "caption", "danger")
              .prop("role", "alert")
              .style({ paddingHorizontal: space.lg })
              .children(t(language, "logging.manual.failed"))
        ),
      // It rides on the keyboard, with what is left beside what it costs.
      BottomBar(h)
        .style({ alignItems: "center", flexDirection: "row" })
        .children(
          Text(h, "caption", "inkSecondary")
            .prop("maxFontSizeMultiplier", LARGEST_IN_BAR)
            .style({ flex: 1 })
            .children(quota),
          Button(h, {
            disabled: Str.trim(text).length < 2,
            id: "analyse",
            label: t(language, "logging.photoConfirmation.analyse"),
            onPress: Message.PressedAnalyse(),
          }).style({ paddingHorizontal: 24 })
        )
    );
  },
});
