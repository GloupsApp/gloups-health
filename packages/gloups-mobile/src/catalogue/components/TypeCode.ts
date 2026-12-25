import * as BackHandler from "@effect/ui-native/kit/BackHandler";
import { KeyboardAvoidingView } from "@effect/ui-native/kit/KeyboardAvoidingView";
import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Heading, Text } from "#kit/Text";
import { theme } from "#kit/theme";

import { RoundButton } from "./RoundButton.ts";

/** How many digits a barcode has. */
const DIGITS = { max: 14, min: 8 };

const Message = UiSchema.TaggedEnum({
  PressedBack: {},
  PressedSearch: {},
  Typed: { text: Schema.String },
});

const TypeCodeEvents = UiSchema.TaggedEnum({
  Closed: {},
  Entered: { barcode: Schema.String },
});

/** The digits under the bars, for a code the camera cannot read. */
export const TypeCode = Native.component({
  name: "TypeCode",
  model: Schema.Struct({ code: Schema.String }),
  message: Message,
  events: TypeCodeEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ code: "" }),
  // Android's own Back would close the scanner under it.
  subscriptions: () => [BackHandler.onPress(Message.PressedBack())],
  update: {
    PressedBack: ($) => $.emit(TypeCodeEvents.Closed()),
    PressedSearch: ($) =>
      $.emit(TypeCodeEvents.Entered({ barcode: $.model.code })),
    Typed: ($, { text }) =>
      $.evolve({
        code: Str.slice(Str.replaceAll(text, /\D/gu, ""), 0, DIGITS.max),
      }),
  },
  view: (h, { code }) => {
    const { insets, language, os, scheme } = h.reads.app;
    const { color, font, radius, space } = theme(scheme);

    return KeyboardAvoidingView(h, {
      props: { behavior: os === "ios" ? "padding" : "height" },
      view: (avoiding) =>
        avoiding
          .root(h.view.style({ backgroundColor: color.background, flex: 1 }))
          .children(
            h.view
              .style({
                alignItems: "flex-start",
                paddingHorizontal: space.lg,
                paddingTop: insets.top + space.sm,
              })
              .children(
                RoundButton(h, {
                  icon: "back",
                  id: "back",
                  label: t(language, "logging.scanner.backToCamera"),
                  onPress: Message.PressedBack(),
                })
              ),
            h.view
              .style({
                flex: 1,
                gap: space.sm,
                paddingHorizontal: space.screen,
                paddingTop: space.md,
              })
              .children(
                Heading(h, "title").children(
                  t(language, "logging.scanner.typeTitle")
                ),
                Text(h, "body", "inkSecondary")
                  .style({ marginBottom: space.sm })
                  .children(t(language, "logging.scanner.typeBody")),
                h.input
                  .value(code)
                  .placeholder("3017620422003")
                  .props({
                    accessibilityLabel: t(language, "logging.scanner.barcode"),
                    autoFocus: true,
                    keyboardType: "number-pad",
                    placeholderTextColor: color.inkTertiary,
                  })
                  .style({
                    ...font.rounded,
                    backgroundColor: color.card,
                    borderCurve: "continuous",
                    borderRadius: radius.card,
                    color: color.ink,
                    fontSize: 26,
                    letterSpacing: 2,
                    minHeight: 60,
                    paddingHorizontal: 18,
                  })
                  .on("input", ({ value }) => Message.Typed({ text: value }))
              ),
            h.view
              .style({
                paddingBottom: Math.max(insets.bottom, space.md),
                paddingHorizontal: space.screen,
              })
              .children(
                Button(h, {
                  disabled: code.length < DIGITS.min,
                  id: "search",
                  label: t(language, "logging.scanner.search"),
                  onPress: Message.PressedSearch(),
                })
              )
          ),
    });
  },
});
