import { GloupsUI } from "@gloups/client/GloupsUI";
import { Outbox } from "@gloups/client/Outbox";
import { SavedBody, SavedDay } from "@gloups/client/saved";
import { DayId } from "@gloups/domain/Day/Day.id";
import { personOf } from "@gloups/domain/owned";
import type { PersonId } from "@gloups/domain/Person.id";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { Haptics } from "#native/services/Haptics";
import { LegacyQueue } from "#sync/LegacyQueue";

/** Sends what waits without its delay, the meals of an earlier build too. */
export class SendWaiting extends Command.Service<SendWaiting>()(
  "days/SendWaiting"
) {}

const SendWaitingLive = SendWaiting.toLayer(
  Effect.gen(function* () {
    const { retry } = yield* Outbox;
    const { convert } = yield* LegacyQueue;

    return () => Effect.andThen(retry, convert);
  })
);

/** Gives up a write that waits, and those that make no sense without it. */
export class ForgetWaiting extends Command.Service<ForgetWaiting>()(
  "days/ForgetWaiting",
  { args: { commandId: Schema.String } }
) {}

const ForgetWaitingLive = ForgetWaiting.toLayer(
  Effect.map(
    Outbox,
    ({ forget }) =>
      ({ commandId }) =>
        forget(commandId)
  )
);

/** The person has read of what could not be sent. */
export class AcknowledgeDropped extends Command.Service<AcknowledgeDropped>()(
  "days/AcknowledgeDropped"
) {}

const AcknowledgeDroppedLive = AcknowledgeDropped.toLayer(
  Effect.gen(function* () {
    const outbox = yield* Outbox;
    const legacy = yield* LegacyQueue;

    return () => Effect.andThen(outbox.acknowledge, legacy.acknowledge);
  })
);

// What is saved follows the live sheet, and stops with it when nothing was
// saved yet: both begin again, and the live one says when it has answered.
const readAgain = (day: DayId) =>
  GloupsUI.DaySheet.invalidate({ key: day }).pipe(
    Effect.andThen(SavedDay.invalidate({ day })),
    Effect.andThen(GloupsUI.DaySheet.get({ key: day }))
  );
const bodyAgain = (person: PersonId) =>
  GloupsUI.BodySheet.invalidate({ key: person }).pipe(
    Effect.andThen(SavedBody.invalidate({ person })),
    Effect.andThen(GloupsUI.BodySheet.get({ key: person }))
  );

/** Reads a day again from the server, and ends when it has answered. */
export class Refresh extends Command.Service<Refresh>()("days/Refresh", {
  args: { day: DayId },
  success: Schema.Void,
}) {}

const RefreshLive = Refresh.toLayer(
  Effect.gen(function* () {
    const { flush } = yield* Outbox;
    const context = yield* Effect.context<
      | Effect.Services<ReturnType<typeof readAgain>>
      | Effect.Services<ReturnType<typeof bodyAgain>>
    >();

    return ({ day }) =>
      Effect.forkDetach(flush).pipe(
        Effect.andThen(
          Effect.all([readAgain(day), bodyAgain(personOf(day))], {
            concurrency: "unbounded",
            discard: true,
          })
        ),
        // Without a network it never answers: the pages say so by themselves.
        Effect.timeout("8 seconds"),
        Effect.ignore,
        Effect.provideContext(context)
      );
  })
);

/** The day whose raised goal was celebrated. */
const CELEBRATED_KEY = "gloups.ring.celebrated";

/** Celebrates a goal raised by movement, once a day. Answers whether it did. */
export class Celebrate extends Command.Service<Celebrate>()("days/Celebrate", {
  args: { date: Schema.String },
  success: Schema.Boolean,
}) {}

export const CelebrateLive = Celebrate.toLayer(
  Effect.gen(function* () {
    const { play } = yield* Haptics;
    const store = yield* KeyValueStore.KeyValueStore;

    return Effect.fnUntraced(function* ({ date }) {
      const last = yield* Effect.orElseSucceed(
        store.get(CELEBRATED_KEY),
        () => undefined
      );

      if (last === date) {
        return false;
      }

      yield* Effect.ignore(store.set(CELEBRATED_KEY, date));
      yield* play("success");

      return true;
    });
  })
);

/** Lets the hand feel that it is holding something. */
export class FeelHold extends Command.Service<FeelHold>()("days/FeelHold") {}

export const FeelHoldLive = FeelHold.toLayer(
  Effect.map(
    Haptics,
    ({ play }) =>
      () =>
        play("step")
  )
);

/** What the pages of the day run, over the services of whoever is signed in. */
export const layer = Layer.mergeAll(
  SendWaitingLive,
  ForgetWaitingLive,
  AcknowledgeDroppedLive,
  RefreshLive,
  CelebrateLive,
  FeelHoldLive
);
