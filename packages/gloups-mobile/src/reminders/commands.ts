import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { Reminders } from "./Reminders.ts";

const OFFERED_KEY = "gloups.reminders.offered";

const ReminderSetting = Schema.Struct({
  on: Schema.Boolean,
  /** Only the system's settings can let them. */
  blocked: Schema.Boolean,
});

/** Whether the reminders are on, and whether they can be. */
export class ReadReminders extends Command.Service<ReadReminders>()(
  "reminders/ReadReminders",
  { success: ReminderSetting }
) {}

const ReadRemindersLive = ReadReminders.toLayer(
  Effect.map(
    Reminders,
    ({ isBlocked, isOn }) =>
      () =>
        Effect.all(
          { on: isOn, blocked: isBlocked },
          { concurrency: "unbounded" }
        )
  )
);

/** Turns the reminders on or off. Answers whether they are on. */
export class SetReminders extends Command.Service<SetReminders>()(
  "reminders/SetReminders",
  { args: { on: Schema.Boolean }, success: Schema.Boolean }
) {}

const SetRemindersLive = SetReminders.toLayer(
  Effect.map(
    Reminders,
    ({ turnOff, turnOn }) =>
      ({ on }) =>
        on ? turnOn : Effect.as(turnOff, false)
  )
);

/** Whether to offer the reminders: once, to someone who never chose and can still be asked. */
export class ReadOffer extends Command.Service<ReadOffer>()(
  "reminders/ReadOffer",
  { success: Schema.Boolean }
) {}

const ReadOfferLive = ReadOffer.toLayer(
  Effect.gen(function* () {
    const { isBlocked, wasSet } = yield* Reminders;
    const store = yield* KeyValueStore.KeyValueStore;

    return () =>
      Effect.all([store.get(OFFERED_KEY), wasSet, isBlocked], {
        concurrency: "unbounded",
      }).pipe(
        Effect.map(
          ([answer, isSet, blocked]) =>
            answer === undefined && !isSet && !blocked
        ),
        Effect.orElseSucceed(() => false)
      );
  })
);

/** Remembers the answer to the offer, and turns them on after a yes. */
export class AnswerOffer extends Command.Service<AnswerOffer>()(
  "reminders/AnswerOffer",
  { args: { yes: Schema.Boolean }, success: Schema.Void }
) {}

const AnswerOfferLive = AnswerOffer.toLayer(
  Effect.gen(function* () {
    const { turnOn } = yield* Reminders;
    const store = yield* KeyValueStore.KeyValueStore;

    return Effect.fnUntraced(function* ({ yes }) {
      yield* Effect.ignore(store.set(OFFERED_KEY, yes ? "yes" : "later"));

      if (yes) {
        yield* turnOn;
      }
    });
  })
);

/** Every command of the reminders. */
export const layer = Layer.mergeAll(
  ReadRemindersLive,
  SetRemindersLive,
  ReadOfferLive,
  AnswerOfferLive
);
