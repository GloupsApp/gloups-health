import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Num from "effect/Number";
import * as Order from "effect/Order";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Subscription from "effect/ui/Subscription";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Glass } from "#kit/Glass";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";
import { LARGEST_IN_BAR } from "#kit/typography";
import { Haptics } from "#native/services/Haptics";
import { Notifications } from "#native/services/Notifications";
import * as Svg from "#native/Svg";

import { countdown } from "../batch.ts";
import { Alert, alertsOf, ringLate } from "../timer-alerts.ts";

export const Timer = Schema.Struct({
  /** The place of its step. */
  step: Schema.Int,
  endsAt: Schema.Int,
  minutes: Schema.Int,
  /** The dish it cooks, or else what the step says. */
  name: Schema.String,
  text: Schema.String,
});

const Message = UiSchema.TaggedEnum({
  Ticked: { at: Schema.Int },
  PressedDone: { step: Schema.Int },
});

const TimerCapsuleEvents = UiSchema.TaggedEnum({
  /** The step of a timer is done. */
  Done: { step: Schema.Int },
});

/** Lets the hand feel that timers end, and has the phone ring if it is late. */
class Ring extends Command.Service<Ring>()("TimerCapsule/Ring", {
  args: { alerts: Schema.Array(Alert) },
}) {}

const RingLive = Ring.toLayer(
  Effect.gen(function* () {
    const { play } = yield* Haptics;
    const notifications = yield* Notifications;

    return ({ alerts }) =>
      Effect.andThen(
        play("success"),
        Effect.provideService(ringLate(alerts), Notifications, notifications)
      );
  })
);

const soonest = Order.mapInput(
  Num.Order,
  ({ endsAt }: typeof Timer.Type) => endsAt
);

const RADIUS = 11;
const AROUND = 2 * Math.PI * RADIUS;

/**
 * The timer that ends first, floating over the steps whatever is in view. It
 * counts on its own, so a second that passes draws this and nothing else.
 */
const Capsule = Native.component({
  name: "TimerCapsule",
  props: Schema.Struct({
    /** Those whose step is not ticked off. */
    timers: Schema.NonEmptyArray(Timer),
    /** How far above the edge of the screen it floats. */
    bottom: Schema.Finite,
  }),
  /** The time it shows: null until the clock is read. */
  model: Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
  message: Message,
  events: TimerCapsuleEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ at: null }),
  update: {
    PressedDone: ($, { step }) => $.emit(TimerCapsuleEvents.Done({ step })),
    Ticked: ($, { at }) => {
      const last = $.model.at;
      const next = $.evolve({ at: () => at });
      // One that ended while nobody looked says so, but rings no more.
      const timers =
        last === null
          ? []
          : Arr.filter(
              $.props.timers,
              ({ endsAt }) => endsAt > last && endsAt <= at
            );
      const { language } = $.reads.app;

      return timers.length > 0
        ? next.run(Ring.make({ alerts: alertsOf({ language, timers }) }))
        : next;
    },
  },
  subscriptions: ({ props }) => [
    Subscription.make(
      "seconds",
      Arr.max(
        Arr.map(props.timers, ({ endsAt }) => endsAt),
        Num.Order
      ),
      (last) =>
        Stream.tick("1 second").pipe(
          Stream.mapEffect(() => Clock.currentTimeMillis),
          // Nothing moves once they have all rung.
          Stream.takeUntil((at) => at >= last),
          Stream.map((at) => Message.Ticked({ at }))
        )
    ),
  ],
  view: (h, { at }) => {
    const { language, scheme } = h.reads.app;
    const { color, radius, space } = theme(scheme);
    const { bottom, timers } = h.props;

    if (at === null) {
      return h.view;
    }

    const [{ endsAt, minutes, name, step, text }, ...others] = Arr.sort(
      timers,
      soonest
    );
    const total = minutes * 60_000;
    const left = Math.max(0, endsAt - at);
    const isOver = left === 0;
    const what = Arr.join(
      [
        name,
        t(language, "planning.session.timer", { minutes }),
        ...(others.length > 0 ? [`+${others.length}`] : []),
      ],
      " · "
    );
    const circle = Svg.Circle.props({
      cx: 14,
      cy: 14,
      fill: "none",
      r: RADIUS,
      strokeWidth: 3,
    });

    return h.view
      .style({
        bottom,
        left: 30,
        pointerEvents: "box-none",
        position: "absolute",
        right: 30,
      })
      .children(
        Glass(h)
          .style({
            alignItems: "center",
            borderRadius: radius.pill,
            flexDirection: "row",
            gap: space.md,
            paddingLeft: space.lg,
            paddingRight: 6,
            paddingVertical: 6,
          })
          .children(
            Svg.Svg({ height: 28, width: 28 })
              .props({
                accessibilityElementsHidden: true,
                importantForAccessibility: "no-hide-descendants",
              })
              .children(
                Svg.G.children(
                  circle.props({ stroke: color.track }),
                  left < total &&
                    circle.props({
                      rotate: [-90, 14, 14],
                      stroke: isOver ? color.positive : color.accent,
                      strokeDasharray: [AROUND * (1 - left / total), AROUND],
                      strokeLinecap: "round",
                    })
                )
              ),
            h.view
              .props({
                accessibilityLabel: isOver
                  ? t(language, "planning.session.readyA11y", { what })
                  : t(language, "planning.session.leftA11y", {
                      time: countdown(left),
                      what,
                    }),
                accessible: true,
              })
              .style({ flex: 1 })
              .children(
                Text(h, "figure", isOver ? "positiveText" : "ink")
                  .props({
                    adjustsFontSizeToFit: true,
                    maxFontSizeMultiplier: LARGEST_IN_BAR,
                    minimumFontScale: 0.6,
                    numberOfLines: 1,
                  })
                  .style({ fontVariant: ["tabular-nums"] })
                  .children(
                    isOver
                      ? t(language, "planning.session.ready")
                      : countdown(left)
                  ),
                Text(h, "caption", "inkSecondary")
                  .props({
                    maxFontSizeMultiplier: LARGEST_IN_BAR,
                    numberOfLines: 1,
                  })
                  .style({ fontSize: 12, lineHeight: 16 })
                  .children(what)
              ),
            Tap(h, {
              id: "done",
              onPress: Message.PressedDone({ step }),
              state: { checked: false },
            })
              .props({
                accessibilityLabel: t(language, "planning.session.checkA11y", {
                  step: text,
                }),
                role: "checkbox",
              })
              .style({
                alignItems: "center",
                backgroundColor: color.surface,
                borderRadius: 22,
                height: 44,
                justifyContent: "center",
                width: 44,
              })
              .children(
                Icon({
                  color: isOver ? color.positiveText : color.ink,
                  name: "check",
                  size: 17,
                  weight: "bold",
                })
              )
          )
      );
  },
});

export const TimerCapsule = Capsule.pipe(Component.provide(RingLive));
