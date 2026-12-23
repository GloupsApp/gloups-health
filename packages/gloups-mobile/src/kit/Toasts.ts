import * as AccessibilityInfo from "@effect/ui-native/kit/AccessibilityInfo";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";

/**
 * What a toast's button runs, with nothing left to provide. The app runs it,
 * so it goes to its end even if the page that offered it is gone.
 */
export const ToastEffect = Schema.declare(
  (value: unknown): value is Effect.Effect<void> => Effect.isEffect(value)
);

const Toast = Schema.Struct({
  message: Schema.String,
  /** A way back, such as "Undo". */
  action: Schema.optional(
    Schema.Struct({ label: Schema.String, run: ToastEffect })
  ),
});

export const ToastsMessage = UiSchema.TaggedEnum({
  Shown: { toast: Toast },
  /** Its time is up. A later toast has a time of its own. */
  Expired: { id: Schema.Int },
  Pressed: {},
  /** It has slid away. */
  Gone: { id: Schema.Int },
});

const Expire = Command.make(
  "Toasts.expire",
  { args: { id: Schema.Int, ms: Schema.Int }, mode: "switch" },
  ({ id, ms }) => Effect.as(Effect.sleep(ms), ToastsMessage.Expired({ id }))
);

const Act = Command.make(
  "Toasts.act",
  { args: { run: ToastEffect } },
  ({ run }) => Effect.as(run, Component.noop)
);

/** One with a button stays longer, to leave time to reach it. */
const SHORT = 3500;
const LONG = 6000;

/**
 * Says what just happened, in a pill over the tab bar. The app hosts it, and
 * any `update` below shows one:
 *
 *   $.send(Toasts, ToastsMessage.Shown({ toast: { message } }))
 *
 * It is drawn on the screens, so an open sheet hides it: close the sheet first.
 */
export const Toasts = Component.define({
  name: "Toasts",
  model: Schema.Struct({
    /** The last one, kept until it has slid away. */
    toast: Schema.NullOr(
      Schema.Struct({
        ...Toast.fields,
        id: Schema.Int,
        leaving: Schema.Boolean,
      })
    ),
    count: Schema.Int,
  }),
  message: ToastsMessage,
  shares: {
    value: ({ model }) => model.toast,
    receives: ["Gone", "Pressed", "Shown"],
  },
  reads: { app: Ambient },
}).make({
  init: () => ({ count: 0, toast: null }),
  update: {
    Expired: ($, { id }) =>
      $.evolve({
        toast: (toast) =>
          toast?.id === id ? { ...toast, leaving: true } : toast,
      }),
    Gone: ($, { id }) =>
      $.evolve({
        toast: (toast) => (toast?.id === id && toast.leaving ? null : toast),
      }),
    Pressed: ($) => {
      const { toast } = $.model;
      const pressed = $.evolve({ toast: () => null });

      return toast?.action === undefined
        ? pressed
        : pressed.run(Act.make({ run: toast.action.run }));
    },
    Shown: ($, { toast }) => {
      const id = $.model.count + 1;
      const { action, message } = toast;

      return $.set({ count: id, toast: { ...toast, id, leaving: false } }).run(
        Expire.make({ id, ms: action === undefined ? SHORT : LONG }),
        AccessibilityInfo.Announce.make({
          announcement:
            action === undefined
              ? message
              : t($.reads.app.language, "logging.toast.withAction", {
                  label: action.label,
                  message,
                }),
        }).pipe(Command.asNoop)
      );
    },
  },
});
