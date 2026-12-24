import * as Dialog from "@effect/ui-native/kit/Alert";
import * as Native from "@effect/ui-native/Native";
import { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as UiSchema from "effect/ui/UiSchema";

import { t } from "#i18n/index";
import { Notifications, timerId } from "#native/services/Notifications";

import { Alert, setAlerts } from "../timer-alerts.ts";
import type { Timer } from "./TimerCapsule.ts";

const Message = UiSchema.TaggedEnum({ Changed: {} });

class SetAlerts extends Command.Service<SetAlerts>()("TimerAlerts/SetAlerts", {
  args: { alerts: Schema.Array(Alert) },
}) {}

const SetAlertsLive = SetAlerts.toLayer(
  Effect.map(
    Notifications,
    (notifications) =>
      ({ alerts }) =>
        Effect.provideService(setAlerts(alerts), Notifications, notifications)
  )
);

/**
 * Asks whether the phone may ring, if it can still be asked, and says whether
 * it was. Only for the press that starts a timer: Android can ask again after a
 * no, and would each time a page opens.
 */
export class AskToRing extends Command.Service<AskToRing>()(
  "TimerAlerts/AskToRing",
  { success: Schema.Boolean }
) {}

export const AskToRingLive = AskToRing.toLayer(
  Effect.map(
    Notifications,
    ({ permission, request }) =>
      () =>
        permission.pipe(
          Effect.flatMap((now) =>
            now === "askable" ? Effect.as(request, true) : Effect.succeed(false)
          ),
          Effect.orElseSucceed(() => false)
        )
  )
);

/** Set once the person was asked whether the phone may ring on time. */
const EXACT_ASKED_KEY = "gloups.timers.exactAsked";

/**
 * Asks once whether the phone may ring on time, and says whether it now may.
 * Android alone has the question, on a screen of its own, so a word comes
 * first. Only for a phone that may ring at all.
 */
export class AskToRingOnTime extends Command.Service<AskToRingOnTime>()(
  "TimerAlerts/AskToRingOnTime",
  { args: { language: Language }, success: Schema.Boolean }
) {}

export const AskToRingOnTimeLive = AskToRingOnTime.toLayer(
  Effect.gen(function* () {
    const { exact, permission, requestExact } = yield* Notifications;
    const store = yield* KeyValueStore.KeyValueStore;

    return Effect.fnUntraced(
      function* ({ language }) {
        const isAskable =
          (yield* permission) === "granted" &&
          (yield* exact) === "askable" &&
          (yield* store.get(EXACT_ASKED_KEY)) === undefined;

        if (!isAskable) {
          return false;
        }

        // Before the question: the app may not live to hear the answer.
        yield* store.set(EXACT_ASKED_KEY, "1");
        const pressed = yield* Dialog.alert({
          buttons: [
            {
              id: "no",
              style: "cancel",
              text: t(language, "planning.session.exactAlert.no"),
            },
            { id: "yes", text: t(language, "planning.session.exactAlert.yes") },
          ],
          message: t(language, "planning.session.exactAlert.message"),
          title: t(language, "planning.session.exactAlert.title"),
        });

        return pressed === "yes" && (yield* requestExact) === "granted";
      },
      Effect.orElseSucceed(() => false)
    );
  })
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
  props: Schema.Struct({
    alerts: Schema.Array(Alert),
    /**
     * How often the person answered: iOS plans nothing before they said yes,
     * and Android plans on time only what is planned after it.
     */
    answers: Schema.Int,
  }),
  model: Schema.Null,
  message: Message,
})
  .make({
    init: ($) => $.set(null).run(SetAlerts.make({ alerts: $.props.alerts })),
    onPropsChange: (props, before) =>
      Equal.equals(props, before) ? undefined : Message.Changed(),
    update: {
      Changed: ($) => $.run(SetAlerts.make({ alerts: $.props.alerts })),
    },
    view: (h) => h.view,
  })
  .pipe(Component.provide(SetAlertsLive));
