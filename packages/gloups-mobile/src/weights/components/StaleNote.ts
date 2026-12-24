import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";

const Message = UiSchema.TaggedEnum({ Lasted: {} });

const Wait = Command.make("StaleNote.wait", {}, () =>
  Effect.as(Effect.sleep("3 seconds"), Message.Lasted())
);

/**
 * Says that the figures are those of the last visit. Draw it while they are:
 * it stays silent for a moment, since every start shows them before the server
 * has answered.
 */
export const StaleNote = Native.component({
  name: "StaleNote",
  model: Schema.Struct({ lasted: Schema.Boolean }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: ($) => $.set({ lasted: false }).run(Wait.make({})),
  update: { Lasted: ($) => $.evolve({ lasted: true }) },
  view: (h, { lasted }) => {
    const { language, scheme } = h.reads.app;
    const { color, radius } = theme(scheme);

    return h.view.children(
      lasted &&
        h.view
          .style({
            backgroundColor: color.surface,
            borderRadius: radius.tile,
            marginTop: 12,
            paddingHorizontal: 16,
            paddingVertical: 12,
          })
          .children(
            Text(h, "caption", "inkOnSurface").children(
              t(language, "home.progress.screen.staleServer")
            )
          )
    );
  },
});
