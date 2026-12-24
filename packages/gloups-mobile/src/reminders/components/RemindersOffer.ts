import * as Native from "@effect/ui-native/Native";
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

const Message = UiSchema.TaggedEnum({
  Read: { offers: Schema.Boolean },
  Answered: { yes: Schema.Boolean },
  Returned: {},
});

const look = ReadOffer.make({}).pipe(
  Command.map((offers) => Message.Read({ offers }))
);

/**
 * Offers the reminders once, after the first meal, in our words before the
 * system's: a system question that is refused cannot be asked again.
 */
export const RemindersOffer = Native.component({
  name: "RemindersOffer",
  props: Schema.Struct({
    /** Someone may choose in the settings, and come back. */
    onScreen: Schema.Boolean,
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: ($) => $.set({ open: false }).run(look),
  onPropsChange: ({ onScreen }, before) =>
    onScreen && !before.onScreen ? Message.Returned() : undefined,
  update: {
    Answered: ($, { yes }) =>
      $.evolve({ open: false }).run(
        AnswerOffer.make({ yes }).pipe(Command.asNoop)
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
          t(language, "planning.reminders.offer.detail")
        ),
        h.view
          .style({ flexDirection: "row", gap: space.sm, marginTop: space.sm })
          .children(
            Button(h, {
              id: "yes",
              label: t(language, "planning.reminders.offer.yes"),
              onPress: Message.Answered({ yes: true }),
              size: "compact",
            }).style({ flex: 1, minHeight: 40 }),
            Button(h, {
              id: "later",
              label: t(language, "common.later"),
              onPress: Message.Answered({ yes: false }),
              size: "compact",
              variant: "secondary",
            }).style({ flex: 1, minHeight: 40 })
          )
      );

    return h.view.children(open && card);
  },
});
