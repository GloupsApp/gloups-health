import * as Native from "@effect/ui-native/Native";
import { Instant } from "@gloups/domain/rules/calendar";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Icon } from "#kit/Icon";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";

import { AnswerOffer, ReadOffer } from "../commands.ts";
import { reminderTimes } from "../hours.ts";

const Message = UiSchema.TaggedEnum({
  Read: { offers: Schema.Boolean },
  PressedContinue: {},
  /** For another tab, or a screen over this one. */
  Left: {},
  Returned: {},
});

const look = ReadOffer.make({}).pipe(
  Command.map((offers) => Message.Read({ offers }))
);

/**
 * Offers the reminders once, after the first meal, in our words before the
 * system's: a system question that is refused cannot be asked again. Its one
 * button leads there, as Apple wants, and it goes away with the tab.
 */
export const RemindersOffer = Native.component({
  name: "RemindersOffer",
  props: Schema.Struct({
    now: Instant,
    /** Someone may choose in the settings, and come back. */
    onScreen: Schema.Boolean,
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: ($) => $.set({ open: false }).run(look),
  onPropsChange: ({ onScreen }, before) => {
    if (onScreen === before.onScreen) {
      return undefined;
    }

    return onScreen ? Message.Returned() : Message.Left();
  },
  update: {
    Left: ($) =>
      $.model.open
        ? $.evolve({ open: false }).run(
            AnswerOffer.make({ yes: false }).pipe(Command.asNoop)
          )
        : $.model,
    PressedContinue: ($) =>
      $.evolve({ open: false }).run(
        AnswerOffer.make({ yes: true }).pipe(Command.asNoop)
      ),
    Read: ($, { offers }) => $.evolve({ open: offers }),
    Returned: ($) => $.run(look),
  },
  view: (h, { open }) => {
    const { language, scheme } = h.reads.app;
    const { color, radius, space } = theme(scheme);

    const card = h.view
      .style({
        backgroundColor: color.card,
        borderCurve: "continuous",
        borderRadius: radius.card,
        gap: space.xs,
        marginHorizontal: space.screen,
        marginTop: space.lg,
        padding: space.lg,
      })
      .children(
        h.view
          .style({ alignItems: "center", flexDirection: "row", gap: space.sm })
          .children(
            Icon({ color: color.accentText, name: "bell", size: 17 }),
            Text(h, "label")
              .style({ flex: 1 })
              .children(t(language, "planning.reminders.offer.title"))
          ),
        Text(h, "caption", "inkSecondary").children(
          t(
            language,
            "planning.reminders.offer.detail",
            reminderTimes({ now: h.props.now, speech: h.reads.app })
          )
        ),
        h.view
          .style({ flexDirection: "row", gap: space.sm, marginTop: space.sm })
          .children(
            Button(h, {
              id: "continue",
              label: t(language, "common.continue"),
              onPress: Message.PressedContinue(),
              size: "compact",
            }).style({ flex: 1, minHeight: 40 })
          )
      );

    return h.view.children(open && card);
  },
});
