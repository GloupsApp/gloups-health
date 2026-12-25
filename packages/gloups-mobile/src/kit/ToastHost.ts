import * as Animation from "@effect/ui-native/kit/Animation";
import * as Native from "@effect/ui-native/Native";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";

import { FLOATING_HEIGHT, floatingBottom } from "./floating.ts";
import { Glass } from "./Glass.ts";
import { Tap } from "./Tap.ts";
import { Text } from "./Text.ts";
import { theme } from "./theme.ts";
import { Toasts, ToastsMessage } from "./Toasts.ts";

const Message = UiSchema.TaggedEnum({
  Pressed: {},
  Settled: { id: Schema.Int },
});

const PLACE = { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] };

/** Draws the toast of `Toasts`, over the screens. The app draws it once. */
export const ToastHost = Native.component({
  name: "ToastHost",
  model: Schema.Null,
  message: Message,
  reads: { app: Ambient, toast: Toasts },
}).make({
  init: () => null,
  update: {
    Pressed: ($) => $.send(Toasts, ToastsMessage.Pressed()),
    Settled: ($, { id }) => $.send(Toasts, ToastsMessage.Gone({ id })),
  },
  view: (h) => {
    const { app, toast } = h.reads;
    const { radius, space } = theme(app.scheme);

    const pill =
      toast !== null &&
      h.view
        .key(String(toast.id))
        .style({ maxWidth: 480, width: "100%" })
        .on("animationEnd", Message.Settled({ id: toast.id }))
        .pipe(
          Animation.style(
            toast.leaving
              ? { opacity: 0, transform: [{ translateY: 25 }, { scale: 1 }] }
              : PLACE,
            app.reduceMotion
              ? Animation.immediate
              : Animation.timing({ duration: toast.leaving ? 180 : 240 }),
            // It arrives by moving only: glass that fades in is never drawn.
            {
              opacity: 1,
              transform: [{ translateY: 40 }, { scale: 0.9 }],
            }
          )
        )
        .children(
          Glass(h)
            .style({
              alignItems: "center",
              borderRadius: radius.pill,
              flexDirection: "row",
              gap: space.sm,
              minHeight: 48,
              paddingLeft: space.xl,
              paddingRight: toast.action === undefined ? space.xl : space.xs,
              paddingVertical: space.xxs,
            })
            .children(
              Text(h, "label")
                .style({ flex: 1, paddingVertical: space.sm })
                .children(toast.message),
              toast.action !== undefined &&
                Tap(h, { id: "action", onPress: Message.Pressed() })
                  .prop("accessibilityLabel", toast.action.label)
                  .style({
                    alignItems: "center",
                    justifyContent: "center",
                    minHeight: 44,
                    minWidth: 44,
                    paddingHorizontal: space.lg,
                  })
                  .children(
                    Text(h, "label", "accentText")
                      .prop("maxFontSizeMultiplier", 1.3)
                      .children(toast.action.label)
                  )
            )
        );

    return h.view
      .style({
        alignItems: "center",
        // Clears the tab bar, and the "Add a meal" over it or in it.
        bottom: floatingBottom(app) + FLOATING_HEIGHT + space.sm,
        left: 0,
        paddingHorizontal: space.lg,
        pointerEvents: "box-none",
        position: "absolute",
        right: 0,
      })
      .children(pill);
  },
});
