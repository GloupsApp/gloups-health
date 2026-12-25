import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { GloupMark } from "#drawings/GloupMark";
import { t } from "#i18n/index";
import { Glass } from "#kit/Glass";
import { Tap } from "#kit/Tap";
import { theme } from "#kit/theme";

import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({ Pressed: {} });

/** The way to the coach: its face in a glass circle, in the same corner of every tab. */
export const CoachButton = Native.component({
  name: "CoachButton",
  model: Schema.Null,
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: {
    Pressed: ($) => $.run(AppRoute.Coach.push().pipe(Command.asNoop)),
  },
  view: (h) => {
    const { language, scheme } = h.reads.app;

    return Tap(h, { haptic: true, id: "coach", onPress: Message.Pressed() })
      .prop("accessibilityLabel", t(language, "home.coach.label"))
      .children(
        Glass(h, { fallback: theme(scheme).color.card, interactive: true })
          .style({
            alignItems: "center",
            borderRadius: 22,
            height: 44,
            justifyContent: "center",
            width: 44,
          })
          .children(GloupMark(h, { props: { enter: false, size: 30 } }))
      );
  },
});
