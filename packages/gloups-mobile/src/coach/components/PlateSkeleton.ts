import * as Animation from "@effect/ui-native/kit/Animation";
import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";

import { BUBBLE_RADIUS } from "./Said.ts";

const Message = UiSchema.TaggedEnum({ Breathed: {} });

const LINES = ["100%", "78%", "90%"] as const;

/** The plate while the coach is still filling it in. */
export const PlateSkeleton = Native.component({
  name: "PlateSkeleton",
  model: Schema.Struct({ bright: Schema.Boolean }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => ({ bright: true }),
  update: {
    Breathed: ($) => $.evolve({ bright: (bright) => !bright }),
  },
  view: (h, { bright }) => {
    const { language, reduceMotion, scheme } = h.reads.app;
    const { color } = theme(scheme);

    const block = (style: Native.ViewStyle) => {
      const view = h.view.style({ backgroundColor: color.track, ...style });

      return reduceMotion
        ? view
        : view.pipe(
            Animation.style(
              { opacity: bright ? 1 : 0.45 },
              Animation.timing({ duration: 700 }),
              { opacity: 0.45 }
            )
          );
    };

    return h.view
      .props({
        accessibilityLabel: t(language, "planning.coach.plate.preparing"),
        accessible: true,
      })
      .style({
        alignSelf: "flex-start",
        backgroundColor: color.card,
        borderRadius: BUBBLE_RADIUS,
        gap: 12,
        padding: 12,
        width: "84%",
      })
      .children(
        h.view
          .style({ alignItems: "center", flexDirection: "row", gap: 12 })
          .children(
            // One of them keeps the time for all.
            block({ borderRadius: 12, height: 48, width: 48 }).on(
              "animationEnd",
              Message.Breathed()
            ),
            Text(h, "bodyStrong").children(
              t(language, "planning.coach.plate.yours")
            )
          ),
        Arr.map(LINES, (width) =>
          block({ borderRadius: 5, height: 10, width }).key(width)
        )
      );
  },
});
