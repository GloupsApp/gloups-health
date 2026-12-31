import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Glass } from "#kit/Glass";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { theme } from "#kit/theme";

import { AppRoute } from "../../routes.ts";

const Message = UiSchema.TaggedEnum({ Pressed: {} });

/** The way to the whole journal, as a glass circle beside the coach. */
export const JournalButton = Native.component({
  name: "JournalButton",
  model: Schema.Null,
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: {
    Pressed: ($) => $.run(AppRoute.History.push().pipe(Command.asNoop)),
  },
  view: (h) => {
    const { language, scheme } = h.reads.app;
    const { color } = theme(scheme);

    return Tap(h, { id: "journal", onPress: Message.Pressed() })
      .props({
        accessibilityHint: t(language, "home.today.journal.hint"),
        accessibilityLabel: t(language, "home.today.journal.label"),
      })
      .children(
        Glass(h, { fallback: color.card, interactive: true })
          .style({
            alignItems: "center",
            borderRadius: 22,
            height: 44,
            justifyContent: "center",
            width: 44,
          })
          .children(Icon({ color: color.ink, name: "book", size: 19 }))
      );
  },
});
