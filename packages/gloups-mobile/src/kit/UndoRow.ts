import * as AccessibilityInfo from "@effect/ui-native/kit/AccessibilityInfo";
import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";

import { Tap } from "./Tap.ts";
import { Text } from "./Text.ts";
import { theme } from "./theme.ts";

const Message = UiSchema.TaggedEnum({
  Appeared: {},
  Expired: {},
  PressedUndo: {},
});

export const UndoRowEvents = UiSchema.TaggedEnum({ Expired: {}, Undone: {} });

// `init` cannot read the language, and the announcement needs it.
const Appear = Command.make("UndoRow.appear", {}, () =>
  Effect.succeed(Message.Appeared())
);

const Expire = Command.make("UndoRow.expire", {}, () =>
  Effect.as(Effect.sleep("6 seconds"), Message.Expired())
);

/**
 * Something just taken off a list, with the way back while it is fresh. It
 * sits in a sheet, where a toast would be hidden. Give each removal a `key` of
 * its own, and stop drawing it on either event.
 */
export const UndoRow = Native.component({
  name: "UndoRow",
  props: Schema.Struct({ name: Schema.String }),
  model: Schema.Null,
  message: Message,
  events: UndoRowEvents,
  reads: { app: Ambient },
}).make({
  init: ($) => $.set(null).run(Appear.make({})),
  update: {
    Appeared: ($) =>
      $.run(
        Expire.make({}),
        AccessibilityInfo.Announce.make({
          announcement: t(
            $.reads.app.language,
            "logging.undoRemove.announce",
            $.props
          ),
        }).pipe(Command.asNoop)
      ),
    Expired: ($) => $.emit(UndoRowEvents.Expired()),
    PressedUndo: ($) => $.emit(UndoRowEvents.Undone()),
  },
  view: (h) => {
    const { language, scheme } = h.reads.app;
    const { color, font, radius, space } = theme(scheme);

    return h.view
      .style({
        alignItems: "center",
        backgroundColor: color.card,
        borderRadius: radius.pill,
        flexDirection: "row",
        gap: space.sm,
        minHeight: 48,
        paddingLeft: space.lg,
        paddingRight: space.xs,
        shadowColor: "#000000",
        shadowOffset: { height: 4, width: 0 },
        shadowOpacity: 0.12,
        shadowRadius: 16,
      })
      .children(
        Text(h, "label")
          .prop("numberOfLines", 2)
          .style({ ...font.body, flex: 1 })
          .children(t(language, "logging.undoRemove.removed", h.props)),
        Tap(h, { id: "undo", onPress: Message.PressedUndo() })
          .prop(
            "accessibilityLabel",
            t(language, "logging.undoRemove.undoLabel", h.props)
          )
          .style({
            alignItems: "center",
            justifyContent: "center",
            minHeight: 44,
            minWidth: 44,
            paddingHorizontal: space.md,
          })
          .children(
            Text(h, "label", "accentText")
              .prop("maxFontSizeMultiplier", 1.3)
              .children(t(language, "logging.undoRemove.undo"))
          )
      );
  },
});
