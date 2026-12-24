import { Pressable } from "@effect/ui-native/kit/Pressable";
import * as Native from "@effect/ui-native/Native";
import { PersonId } from "@gloups/domain/Person.id";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Icon } from "#kit/Icon";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";

import { LogWeight } from "../commands.ts";
import { isPlausibleKg } from "../progress.ts";

const Message = UiSchema.TaggedEnum({
  Opened: {},
  Typed: { text: Schema.String },
  Saved: {},
  Kept: {},
  Failed: {},
});

/** People type a comma or a point, whichever their keyboard has. */
const read = (text: string): number => Number(Str.replace(",", ".")(text));

/**
 * Weighing yourself is a daily gesture, and going through the profile for it
 * is not. The budget follows the scale, so this is not only a curve.
 */
export const WeighInField = Native.component({
  name: "WeighInField",
  props: Schema.Struct({ person: PersonId }),
  model: Schema.Struct({
    open: Schema.Boolean,
    text: Schema.String,
    saving: Schema.Boolean,
    failed: Schema.Boolean,
  }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => ({ failed: false, open: false, saving: false, text: "" }),
  update: {
    Failed: ($) => $.evolve({ failed: true, saving: false }),
    Kept: ($) => $.evolve({ open: false, saving: false, text: "" }),
    Opened: ($) => $.evolve({ open: true }),
    // A second press comes before the button is drawn as disabled.
    Saved: ($) =>
      $.model.saving
        ? $.model
        : $.evolve({ failed: false, saving: true }).run(
            LogWeight.make({
              kg: read($.model.text),
              person: $.props.person,
            }).pipe(
              Command.match({
                onFailure: () => Message.Failed(),
                onSuccess: () => Message.Kept(),
              })
            )
          ),
    Typed: ($, { text }) => $.evolve({ text }),
  },
  view: (h, { failed, open, saving, text }) => {
    const { language, scheme } = h.reads.app;
    const { color, radius, space, text: styles } = theme(scheme);

    if (!open) {
      const label = t(language, "home.progress.weighIn.log");

      return Pressable(h, {
        onPress: Message.Opened(),
        props: { pressedStyle: { opacity: 0.6 } },
      })
        .key("closed")
        .props({ accessibilityLabel: label, accessible: true, role: "button" })
        .style({
          alignItems: "center",
          backgroundColor: `${color.accent}24`,
          borderRadius: radius.pill,
          flexDirection: "row",
          gap: 6,
          justifyContent: "center",
          marginTop: 12,
          minHeight: 44,
        })
        .children(
          Icon({
            color: color.accentText,
            name: "plus",
            size: 15,
            weight: "bold",
          }),
          Text(h, "label", "accentText").children(label)
        );
    }

    return h.view
      .key("open")
      .style({ gap: space.xs, marginTop: 12 })
      .children(
        h.view
          .style({ alignItems: "center", flexDirection: "row", gap: space.sm })
          .children(
            h.input
              .value(text)
              .placeholder(t(language, "home.progress.weighIn.placeholder"))
              .props({
                accessibilityLabel: t(
                  language,
                  "home.progress.weighIn.kgLabel"
                ),
                autoFocus: true,
                keyboardType: "decimal-pad",
                placeholderTextColor: color.inkTertiary,
              })
              .style({
                backgroundColor: color.surface,
                borderRadius: radius.pill,
                flex: 1,
                minHeight: 44,
                paddingHorizontal: 16,
                ...styles.bodyStrong,
                color: color.ink,
                // iOS draws the text of a field low under a line height.
                lineHeight: undefined,
              })
              .on("input", ({ value }) => Message.Typed({ text: value })),
            Text(h, "body", "inkSecondary").children("kg"),
            Button(h, {
              disabled: !isPlausibleKg(read(text)),
              id: "save",
              label: t(language, "common.save"),
              loading: saving,
              onPress: Message.Saved(),
              size: "compact",
            })
          ),
        failed &&
          Text(h, "caption", "danger").children(
            t(language, "home.progress.weighIn.failed")
          )
      );
  },
});
