import * as Native from "@effect/ui-native/Native";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as UiSchema from "effect/ui/UiSchema";

import { t } from "#i18n/index";
import {
  isTimer,
  Notifications,
  timerId,
} from "#native/services/Notifications";

import { Timer } from "./TimerCapsule.ts";

const Message = UiSchema.TaggedEnum({ Changed: {} });

const Alert = Schema.Struct({
  at: Schema.Int,
  body: Schema.String,
  id: Schema.String,
  title: Schema.String,
});

/** Leaves the phone with these alerts, and no other of a timer. */
export class SetAlerts extends Command.Service<SetAlerts>()("plans/SetAlerts", {
  args: { alerts: Schema.Array(Alert) },
}) {}

const SetAlertsLive = SetAlerts.toLayer(
  Effect.map(Notifications, (notifications) =>
    Effect.fnUntraced(
      function* ({ alerts }) {
        const now = yield* Clock.currentTimeMillis;
        const ahead = Arr.filter(alerts, ({ at }) => at > now);
        yield* notifications.cancelWhere(isTimer);

        if (
          Arr.isReadonlyArrayNonEmpty(ahead) &&
          (yield* notifications.permission) === "askable"
        ) {
          yield* notifications.request;
        }

        yield* Effect.forEach(
          ahead,
          (alert) =>
            notifications.schedule({ ...alert, href: "/batch/session" }),
          { concurrency: 1, discard: true }
        );
      },
      // Without them, the page still shows and shakes.
      (setting) => Effect.ignore(setting),
      Effect.uninterruptible
    )
  )
);

/** What the phone says as each timer ends. */
export const alertsOf = (
  timers: readonly (typeof Timer.Type)[],
  language: Language
): readonly (typeof Alert.Type)[] =>
  Arr.map(timers, ({ endsAt, name, step, text }) => ({
    at: endsAt,
    body: text,
    id: timerId(step),
    title: t(language, "planning.session.alert", { what: name }),
  }));

/**
 * Has the phone ring for the timers that run, for whoever put it down or left
 * the app. It shows nothing, and leaving the page stops none of them.
 */
export const TimerAlerts = Native.component({
  name: "TimerAlerts",
  props: Schema.Struct({ alerts: Schema.Array(Alert) }),
  model: Schema.Null,
  message: Message,
})
  .make({
    init: ($) => $.set(null).run(SetAlerts.make({ alerts: $.props.alerts })),
    onPropsChange: ({ alerts }, before) =>
      Equal.equals(alerts, before.alerts) ? undefined : Message.Changed(),
    update: {
      Changed: ($) => $.run(SetAlerts.make({ alerts: $.props.alerts })),
    },
    view: (h) => h.view,
  })
  .pipe(Component.provide(SetAlertsLive));
