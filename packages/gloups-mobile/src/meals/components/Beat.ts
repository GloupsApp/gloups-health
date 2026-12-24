import * as Native from "@effect/ui-native/Native";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Subscription from "effect/ui/Subscription";
import * as UiSchema from "effect/ui/UiSchema";

const Message = UiSchema.TaggedEnum({ Beat: {} });

/**
 * Goes up, then down, for as long as it is drawn, so what waits looks alive:
 * animate toward `up` over the same time. `ms` null keeps it still, for whoever
 * asked for less motion.
 */
export const Beat = Native.component({
  name: "Beat",
  props: Schema.Struct({ ms: Schema.NullOr(Schema.Int) }),
  model: Schema.Struct({ up: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ up: false }),
  subscriptions: ({ props: { ms } }) => [
    ms !== null &&
      Subscription.make("beat", ms, (every) =>
        Stream.concat(
          Stream.succeed(Message.Beat()),
          Stream.fromSchedule(Schedule.spaced(every)).pipe(
            Stream.map(() => Message.Beat())
          )
        )
      ),
  ],
  update: { Beat: ($) => $.evolve({ up: (up) => !up }) },
  parts: (_, { up }) => ({ up }),
});
