import { GloupsUI } from "@gloups/client/GloupsUI";
import { Outbox } from "@gloups/client/Outbox";
import { SavedBody, SavedDay } from "@gloups/client/saved";
import { Draft } from "@gloups/client/Write";
import { DayId } from "@gloups/domain/Day/Day.id";
import { EatPlanned } from "@gloups/domain/Day/EatPlanned.command";
import { LogMeal } from "@gloups/domain/Day/LogMeal.command";
import { RemoveMeal } from "@gloups/domain/Day/RemoveMeal.command";
import { PastDayMeal } from "@gloups/domain/Journal/Habits.state";
import { personOf } from "@gloups/domain/owned";
import type { PersonId } from "@gloups/domain/Person.id";
import { localHour } from "@gloups/domain/rules/calendar";
import { MealType, mealTypeForHour, totalsOf } from "@gloups/domain/rules/meal";
import { PlannedMeal } from "@gloups/domain/rules/planned";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { ToastEffect } from "#kit/Toasts";
import { undoing } from "#kit/undoing";
import { Haptics } from "#native/services/Haptics";
import { LegacyQueue } from "#sync/LegacyQueue";
import { phoneZone } from "#sync/moments";

/** The phone could not store it, so nothing was kept. */
export const NotKept = Schema.TaggedStruct("NotKept", {});
const notKept = Effect.mapError(() => NotKept.make({}));

/** An id nothing else has. */
const newId = Effect.sync(() => SecureRandom.uuidV4Unsafe());

/** Keeps a write, under a name of its own. It shows at once. */
export class Write extends Command.Service<Write>()("days/Write", {
  args: { draft: Draft },
  error: NotKept,
  success: Schema.Void,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Outbox,
      ({ add }) =>
        ({ draft }) =>
          Effect.flatMap(newId, (id) => add(draft, id)).pipe(notKept)
    )
  );
}

/** A planned meal was eaten, now and as it was planned. */
export class EatPlan extends Command.Service<EatPlan>()("days/EatPlan", {
  args: { day: DayId, plan: PlannedMeal },
  error: NotKept,
  success: Schema.Void,
}) {
  static readonly layer = this.toLayer(
    Effect.map(Outbox, ({ add }) =>
      Effect.fnUntraced(function* ({ day, plan }) {
        const mealId = yield* newId;
        const eatenAt = yield* Clock.currentTimeMillis;

        yield* add(
          {
            plan,
            write: EatPlanned.make({
              eatenAt,
              from: day,
              mealId,
              mealType: plan.mealType,
              to: day,
            }),
          },
          mealId
        ).pipe(notKept);
      })
    )
  );
}

/** Set once the person has been told that a meal is filed by what it holds. */
const EXPLAINED_KEY = "gloups.momentExplained";

/** Logs again, now, a meal as it was the last time. */
export class RepeatMeal extends Command.Service<RepeatMeal>()(
  "days/RepeatMeal",
  {
    args: {
      day: DayId,
      meal: PastDayMeal,
      /** What to say when the meal cannot be taken back. */
      undoFailed: Schema.String,
    },
    error: NotKept,
    success: Schema.Struct({
      kcal: Schema.Int,
      mealType: MealType,
      /** Whether to say why it is filed there: the clock would say another. */
      explains: Schema.Boolean,
      undo: ToastEffect,
    }),
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { add } = yield* Outbox;
      const { play } = yield* Haptics;
      const store = yield* KeyValueStore.KeyValueStore;
      const undo = yield* undoing;

      /** Once, to someone the moment may surprise. */
      const explains = Effect.fnUntraced(function* (
        mealType: MealType,
        eatenAt: number
      ) {
        const timeZone = yield* phoneZone;

        if (mealTypeForHour(localHour(eatenAt, timeZone)) === mealType) {
          return false;
        }

        const told = yield* store.get(EXPLAINED_KEY);
        yield* store.set(EXPLAINED_KEY, "1");

        return told === undefined;
      });

      return Effect.fnUntraced(function* ({ day, meal, undoFailed }) {
        const mealId = yield* newId;
        const eatenAt = yield* Clock.currentTimeMillis;
        const { mealType, source, spread, title } = meal;
        // A command is stricter than what was once logged.
        const write = yield* Schema.decodeEffect(LogMeal)({
          _tag: "LogMeal",
          day,
          eatenAt,
          items: Arr.map(
            meal.items,
            ({ id: _id, unscaled: _unscaled, ...food }) => food
          ),
          mealId,
          mealType,
          photos: [],
          source,
          spread,
          title,
        }).pipe(notKept);

        yield* add({ write }, mealId).pipe(notKept);
        yield* play("success");

        return {
          explains: yield* explains(mealType, eatenAt).pipe(
            Effect.orElseSucceed(() => false)
          ),
          kcal: totalsOf(meal).totalKcal,
          mealType,
          undo: undo({
            failed: undoFailed,
            run: Effect.flatMap(newId, (id) =>
              add({ write: RemoveMeal.make({ day, mealId }) }, id)
            ),
          }),
        };
      });
    })
  );
}

/** Sends what waits without its delay, the meals of an earlier build too. */
export class SendWaiting extends Command.Service<SendWaiting>()(
  "days/SendWaiting"
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { retry } = yield* Outbox;
      const { convert } = yield* LegacyQueue;

      return () => Effect.andThen(retry, convert);
    })
  );
}

/** Gives up a write that waits, and those that make no sense without it. */
export class ForgetWaiting extends Command.Service<ForgetWaiting>()(
  "days/ForgetWaiting",
  { args: { commandId: Schema.String } }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Outbox,
      ({ forget }) =>
        ({ commandId }) =>
          forget(commandId)
    )
  );
}

/** The person has read of what could not be sent. */
export class AcknowledgeDropped extends Command.Service<AcknowledgeDropped>()(
  "days/AcknowledgeDropped"
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const outbox = yield* Outbox;
      const legacy = yield* LegacyQueue;

      return () => Effect.andThen(outbox.acknowledge, legacy.acknowledge);
    })
  );
}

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
}) {
  static readonly layer = this.toLayer(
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
}

/** The day whose raised goal was celebrated. */
const CELEBRATED_KEY = "gloups.ring.celebrated";

/** Celebrates a goal raised by movement, once a day. Answers whether it did. */
export class Celebrate extends Command.Service<Celebrate>()("days/Celebrate", {
  args: { date: Schema.String },
  success: Schema.Boolean,
}) {
  static readonly layer = this.toLayer(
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
}

/** Lets the hand feel that it is holding something. */
export class FeelHold extends Command.Service<FeelHold>()("days/FeelHold") {
  static readonly layer = this.toLayer(
    Effect.map(
      Haptics,
      ({ play }) =>
        () =>
          play("step")
    )
  );
}

/** What the pages of the day run, over the services of whoever is signed in. */
export const layer = Layer.mergeAll(
  Write.layer,
  EatPlan.layer,
  RepeatMeal.layer,
  SendWaiting.layer,
  ForgetWaiting.layer,
  AcknowledgeDropped.layer,
  Refresh.layer,
  Celebrate.layer,
  FeelHold.layer
);
