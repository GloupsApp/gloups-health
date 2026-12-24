import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";

import { SheetTitle } from "./look.ts";
import { Paragraph } from "./Paragraph.ts";

const Message = UiSchema.TaggedEnum({
  Typed: { text: Schema.String },
  PressedCancel: {},
  PressedManual: {},
  PressedAnalyse: {},
});

export const WritingEvents = UiSchema.TaggedEnum({
  Cancelled: {},
  /** What was eaten, for the model to read. */
  Described: { text: Schema.String },
  /** The person would rather log it by hand. */
  ByHand: { text: Schema.String },
});

const isEnough = (text: string) => Str.trim(text).length >= 2;

/**
 * The sentence written over the camera. Bind it to the page, so that closing
 * the drawer loses none of the letters: typing draws this and not the camera.
 */
export const Writing = Native.component({
  name: "Writing",
  model: Schema.Struct({ text: Schema.String }),
  message: Message,
  events: WritingEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ text: "" }),
  update: {
    // The key of the keyboard is there before anything is written.
    PressedAnalyse: ($) =>
      isEnough($.model.text)
        ? $.emit(WritingEvents.Described({ text: Str.trim($.model.text) }))
        : $.model,
    PressedCancel: ($) => $.emit(WritingEvents.Cancelled()),
    PressedManual: ($) =>
      $.emit(WritingEvents.ByHand({ text: Str.trim($.model.text) })),
    Typed: ($, { text }) => $.evolve({ text }),
  },
  view: (h, { text }) => {
    const { language, scheme } = h.reads.app;
    const { color, space } = theme(scheme);

    return h.view.style({ gap: space.md }).children(
      SheetTitle(h, {
        cancel: t(language, "common.cancel"),
        label: t(language, "logging.camera.backToPhoto"),
        onCancel: Message.PressedCancel(),
        title: t(language, "logging.log.title"),
      }),
      Paragraph(h, {
        label: t(language, "logging.log.inputLabel"),
        placeholder: t(language, "logging.log.placeholder"),
        value: text,
      })
        .props({ returnKeyType: "send", submitBehavior: "submit" })
        .style({
          backgroundColor: color.surface,
          borderRadius: 18,
          minHeight: 72,
        })
        .on("input", ({ value }) => Message.Typed({ text: value }))
        .on("submit", Message.PressedAnalyse()),
      h.view
        .style({ alignItems: "center", flexDirection: "row", gap: 10 })
        .children(
          Tap(h, { id: "manual", onPress: Message.PressedManual() })
            .style({
              alignItems: "center",
              flex: 1,
              flexDirection: "row",
              gap: 6,
              minHeight: 44,
            })
            .children(
              Icon({ color: color.accentText, name: "pencil", size: 15 }),
              Text(h, "label", "accentText").children(
                t(language, "logging.log.manualShort")
              )
            ),
          Button(h, {
            disabled: !isEnough(text),
            id: "analyse",
            label: t(language, "logging.photoConfirmation.analyse"),
            onPress: Message.PressedAnalyse(),
          }).prop(
            "accessibilityLabel",
            t(language, "logging.camera.analyseMeal")
          )
        )
    );
  },
});
