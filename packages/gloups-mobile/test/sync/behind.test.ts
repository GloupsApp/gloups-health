import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import { Outbox } from "@gloups/client/Outbox";
import { SavedCooking, SavedDay } from "@gloups/client/saved";
import { Account } from "@gloups/domain/Account/Account.aggregate";
import { GiveHealthConsent } from "@gloups/domain/Account/GiveHealthConsent.command";
import { RecordStoreEvent } from "@gloups/domain/Account/RecordStoreEvent.command";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { PlanMeal } from "@gloups/domain/Day/PlanMeal.command";
import { RemoveMeal } from "@gloups/domain/Day/RemoveMeal.command";
import { CallOffBatch } from "@gloups/domain/Kitchen/CallOffBatch.command";
import { ConfirmBatch } from "@gloups/domain/Kitchen/ConfirmBatch.command";
import { Cooking } from "@gloups/domain/Kitchen/Cooking.aggregate";
import { DraftBatch } from "@gloups/domain/Kitchen/DraftBatch.command";
import type { ShoppingItem } from "@gloups/domain/Kitchen/ShoppingItem";
import type { PersonId } from "@gloups/domain/Person.id";
import { DAY_MS } from "@gloups/domain/rules/calendar";
import { planOf } from "@gloups/domain/rules/planned";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Order from "effect/Order";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";

import * as HealthStore from "../../src/native/services/HealthStore.ts";
import { isTimer, timerId } from "../../src/native/services/Notifications.ts";
import { Progress } from "../../src/plans/kept.ts";
import { behindTheScreens } from "../../src/sync/behind.ts";
import { CONSENT_VERSION, untilAgreed } from "../../src/sync/consent.ts";
import { clearPhone } from "../../src/sync/leaving.ts";
import { dishes, request } from "../plans/kitchen.ts";
import {
  agree,
  alex,
  aMoment,
  answers,
  date,
  eventually,
  inFront,
  journal,
  logged,
  makePhone,
  monday,
  now,
  profiled,
  sam,
  setClock,
} from "./journal.ts";

const tomorrow = "2026-12-22";

const eggs: ShoppingItem = {
  id: "i1",
  name: "Eggs",
  quantity: null,
  alternative: null,
  checked: false,
  plannedFor: { date, mealType: "dinner", title: "Omelette" },
  usedFor: null,
  batchId: null,
  weekId: null,
};

/** One launch of the app, with all that goes on behind it. */
const signedIn = Effect.gen(function* () {
  yield* setClock;
  yield* agree;
  const phone = yield* makePhone;
  const meals = new Map<string, HealthStore.MealExport>();
  yield* phone.store.set("gloups.health.connected", "true");
  yield* phone.store.set("gloups.reminders", "on");

  const launch = (
    person: PersonId = sam,
    shopping: readonly ShoppingItem[] = []
  ) =>
    behindTheScreens({
      person,
      shopping: Stream.concat(Stream.succeed(shopping), Stream.never),
    }).pipe(
      Layer.provideMerge(phone.app(HealthStore.layerTest({ meals }), person))
    );

  return { ...phone, launch, meals };
});

/** What the server learns from elsewhere, such as an assistant. */
const elsewhere = (meal: Parameters<typeof logged>[0]) =>
  Day.use((days) => days.send(logged(meal))).pipe(
    Effect.provideService(CurrentPerson, { personId: sam })
  );

/** What is done to their cooking, from anywhere. */
const kitchen = <E, R>(
  act: (cooking: Cooking["Service"]) => Effect.Effect<unknown, E, R>
) =>
  Cooking.use(act).pipe(
    Effect.provideService(CurrentPerson, { personId: sam })
  );

const tick = TestClock.adjust("1 second");

layer(Layer.merge(journal(), TestDevice.layer("ios")), { buildPerTest: true })(
  "behind the screens",
  (it) => {
    it.effect("sends nothing before they agree to what is done with it", () =>
      Effect.gen(function* () {
        yield* setClock;
        const phone = yield* makePhone;
        const accounts = yield* Account;
        yield* accounts
          .send(
            GiveHealthConsent.make({
              person: sam,
              version: CONSENT_VERSION - 1,
            })
          )
          .pipe(Effect.provideService(CurrentPerson, { personId: sam }));
        const write = logged({ mealId: "m-1" });
        const isSent = Effect.sync(() =>
          Arr.contains(phone.network.sent, "LogMeal")
        );
        // Left by the build before, on a phone with no network.
        phone.network.up = false;
        yield* Outbox.use(({ add }) => add({ write }, "c-1")).pipe(
          Effect.provide(phone.app())
        );
        phone.network.sent.length = 0;
        phone.network.up = true;

        yield* Effect.gen(function* () {
          const outbox = yield* Outbox;
          yield* tick;
          yield* aMoment;
          yield* inFront(false);
          yield* inFront(true);
          yield* outbox.retry;
          yield* TestClock.adjust("1 hour");
          yield* aMoment;
          yield* isSent.pipe(answers(false));

          yield* agree;
          yield* eventually(isSent, true);
        }).pipe(
          Effect.provide(
            behindTheScreens({ person: sam, shopping: Stream.never }).pipe(
              Layer.provideMerge(phone.app(undefined, sam, untilAgreed))
            )
          )
        );
      })
    );

    it.effect("the widget waits for a goal that is theirs", () =>
      Effect.gen(function* () {
        const { launch, widget } = yield* signedIn;
        yield* Effect.gen(function* () {
          yield* tick;
          yield* aMoment;
          yield* tick;
          expect(widget.day).toBeUndefined();

          yield* profiled();
          yield* eventually(
            Effect.andThen(
              tick,
              Effect.sync(() => widget.day?.budget)
            ),
            2406
          );
        }).pipe(Effect.provide(launch()));
      })
    );

    it.effect("Health and the widget follow what is eaten today", () =>
      Effect.gen(function* () {
        const { launch, meals, widget } = yield* signedIn;
        yield* profiled();
        yield* Effect.gen(function* () {
          const eaten = Effect.andThen(
            tick,
            Effect.sync(() => widget.day?.eaten)
          );
          yield* eventually(eaten, 0);

          yield* elsewhere({ mealId: "m-1" });
          yield* eventually(eaten, 130);
          yield* eventually(
            Effect.sync(() => meals.get("m-1")?.kcal),
            130
          );
          expect(widget.day).toStrictEqual({
            date,
            budget: 2406,
            eaten: 130,
            remaining: 2276,
            moved: 0,
            usual: 0,
            bonus: 0,
          });
        }).pipe(Effect.provide(launch()));
      })
    );

    it.effect(
      "the widget counts a meal that still waits, Health does not",
      () =>
        Effect.gen(function* () {
          const { launch, meals, network, widget } = yield* signedIn;
          yield* profiled();
          yield* Effect.gen(function* () {
            const eaten = Effect.andThen(
              tick,
              Effect.sync(() => widget.day?.eaten)
            );
            yield* eventually(eaten, 0);

            network.up = false;
            const { add } = yield* Outbox;
            yield* add({ write: logged({ mealId: "m-1" }) }, "c-1");
            yield* eventually(eaten, 130);
            expect(meals.size).toBe(0);

            network.up = true;
            yield* inFront(false);
            yield* TestClock.adjust("2 minutes");
            yield* inFront(true);
            yield* eventually(
              Effect.sync(() => meals.get("m-1")?.kcal),
              130
            );
          }).pipe(Effect.provide(launch()));
        })
    );

    it.effect("what waits for tomorrow goes once they subscribe", () =>
      Effect.gen(function* () {
        const { launch, network } = yield* signedIn;
        const accounts = yield* Account;
        yield* agree;
        yield* Effect.gen(function* () {
          const outbox = yield* Outbox;
          network.breaks = true;
          yield* outbox.add({ write: logged({ mealId: "m-1" }) }, "c-1");
          const waits = Effect.map(outbox.current, ({ entries }) =>
            Arr.flatMap(entries, ({ committed, waitsUntil }) =>
              committed === null ? [waitsUntil !== null] : []
            )
          );
          yield* eventually(waits, [true]);
          network.breaks = false;
          yield* tick;
          yield* waits.pipe(answers([true]));

          yield* accounts.send(
            RecordStoreEvent.make({
              paidUntil: null,
              person: sam,
              product: "monthly",
              saidAt: 1,
              type: "INITIAL_PURCHASE",
            })
          );
          yield* eventually(waits, []);
        }).pipe(Effect.provide(launch()));
      })
    );

    it.effect("Health hears nothing from a day that may be out of date", () =>
      Effect.gen(function* () {
        const { launch, meals, network, store } = yield* signedIn;
        yield* elsewhere({ mealId: "m-1" });
        const written = Effect.andThen(
          tick,
          Effect.sync(() => meals.size)
        );
        yield* eventually(written, 1).pipe(Effect.provide(launch()));
        yield* store.remove("gloups.p.sam.health.meals");
        meals.clear();

        network.up = false;
        yield* Effect.gen(function* () {
          const day = yield* SavedDay.changes({ day: monday }).pipe(
            Stream.runHead
          );
          expect(day).toMatchObject({ value: { waiting: true } });
          yield* aMoment;
          yield* eventually(written, 0);

          network.up = true;
          yield* TestClock.adjust("10 seconds");
          yield* eventually(written, 1);
        }).pipe(Effect.provide(launch()));
      })
    );

    it.effect("Health hears of a meal put on another day from here", () =>
      Effect.gen(function* () {
        const { launch, meals } = yield* signedIn;
        yield* Effect.gen(function* () {
          const { add } = yield* Outbox;
          yield* add(
            {
              write: logged({
                mealId: "m-0",
                day: dayOf(sam, "2026-12-14"),
                eatenAt: now - 7 * DAY_MS,
              }),
            },
            "c-1"
          );
          yield* eventually(
            Effect.sync(() => meals.get("m-0")?.kcal),
            130
          );
        }).pipe(Effect.provide(launch()));
      })
    );

    it.effect("Health lets go of a meal removed here, whoever wrote it", () =>
      Effect.gen(function* () {
        const { launch, meals, network } = yield* signedIn;
        const day = dayOf(sam, "2026-12-14");
        const eatenAt = now - 7 * DAY_MS;
        // An earlier build wrote them, and this one was not told.
        for (const mealId of ["old", "kept"]) {
          yield* elsewhere({ mealId, day, eatenAt });
          meals.set(mealId, {
            id: mealId,
            eatenAt,
            kcal: 130,
            proteinG: 3,
            carbG: 28,
            fatG: 0,
          });
        }

        yield* Effect.gen(function* () {
          const { add } = yield* Outbox;
          network.up = false;
          yield* add({ write: RemoveMeal.make({ day, mealId: "old" }) }, "c-1");
          yield* aMoment;
          expect(meals.size).toBe(2);
        }).pipe(Effect.provide(launch()));

        network.up = true;
        yield* eventually(
          Effect.sync(() => [...meals.keys()]),
          ["kept"]
        ).pipe(Effect.provide(launch()));
      })
    );

    it.effect("all move to the next day at midnight", () =>
      Effect.gen(function* () {
        const { launch, widget } = yield* signedIn;
        yield* profiled();
        yield* Effect.gen(function* () {
          const day = Effect.andThen(
            tick,
            Effect.sync(() => widget.day?.date)
          );
          yield* eventually(day, date);
          yield* TestClock.adjust("1 day");
          yield* eventually(day, tomorrow);
        }).pipe(Effect.provide(launch()));
      })
    );

    it.effect("the reminders know tonight's dinner and what it needs", () =>
      Effect.gen(function* () {
        const { launch, scheduled } = yield* signedIn;
        yield* Day.use((days) =>
          days.send(
            PlanMeal.make({
              day: monday,
              mealType: "dinner",
              plan: planOf({ title: "Omelette", totalKcal: 400 }),
            })
          )
        ).pipe(Effect.provideService(CurrentPerson, { personId: sam }));
        yield* eventually(
          Effect.andThen(
            tick,
            Effect.sync(() =>
              Arr.map([...scheduled.values()], ({ body }) => body)
            )
          ),
          [
            "You're missing eggs, if you pass a shop.",
            "A photo is enough, even late: Gloups does the counting.",
          ]
        ).pipe(Effect.provide(launch(sam, [eggs])));
      })
    );

    /** Sam cooks `batch-1`, with an alert left by the timers of `timed`. */
    const cooking = Effect.fnUntraced(function* (
      timed: string,
      kept: Partial<Pick<Progress, "checked" | "timers">> = {}
    ) {
      const phone = yield* signedIn;
      yield* kitchen(({ send }) =>
        send(
          DraftBatch.make({
            batchId: "batch-1",
            minutes: 90,
            person: sam,
            plan: dishes,
            request,
          })
        )
      );
      yield* kitchen(({ send }) =>
        send(
          ConfirmBatch.make({ batchId: "batch-1", language: "en", person: sam })
        )
      );
      const progress = yield* Schema.encodeEffect(
        Schema.fromJsonString(Progress)
      )({ batchId: timed, checked: [], shopped: true, timers: [], ...kept });
      yield* phone.store.set(`gloups.p.${sam}.cookingProgress`, progress);
      const id = timerId(0);
      phone.scheduled.set(id, {
        at: now + DAY_MS,
        body: "Roast the chicken",
        href: "/batch/session",
        id,
        title: "Time's up: Roast chicken",
      });
      const rings = Effect.andThen(
        tick,
        Effect.sync(() => phone.scheduled.has(id))
      );

      return { ...phone, rings };
    });

    it.effect("no timer rings for a session called off anywhere", () =>
      Effect.gen(function* () {
        const { launch, rings } = yield* cooking("batch-1");

        yield* Effect.gen(function* () {
          yield* SavedCooking.changes({ person: sam }).pipe(
            Stream.filter(AsyncResult.isSuccess),
            Stream.filter(({ waiting }) => !waiting),
            Stream.runHead
          );
          yield* aMoment;
          yield* eventually(rings, true);

          yield* kitchen(({ send }) =>
            send(CallOffBatch.make({ batchId: "batch-1", person: sam }))
          );
          yield* eventually(rings, false);
        }).pipe(Effect.provide(launch()));
      })
    );

    it.effect("nor for one replaced by another while the app was closed", () =>
      Effect.gen(function* () {
        const { launch, rings } = yield* cooking("batch-0");

        yield* eventually(rings, false).pipe(Effect.provide(launch()));
      })
    );

    /** Turning exact alarms off drops them all, and closes the app. */
    it.effect("a timer whose alarm Android dropped rings again", () =>
      Effect.gen(function* () {
        const endsAt = now + 40 * 60_000;
        const { launch, network, rings, scheduled } = yield* cooking(
          "batch-1",
          { timers: [{ endsAt, step: 0 }] }
        );
        const id = timerId(0);

        for (const up of [true, false]) {
          // A kitchen may have no network: what was saved is enough.
          network.up = up;
          scheduled.delete(id);
          yield* eventually(rings, true).pipe(Effect.provide(launch()));
          expect(scheduled.get(id)).toStrictEqual({
            at: endsAt,
            body: "Roast the chicken",
            href: "/batch/session",
            id,
            title: "Time's up: Roast chicken",
          });
        }
      })
    );

    it.effect("a launch leaves the alert that is late, and adds no other", () =>
      Effect.gen(function* () {
        const { launch, scheduled } = yield* cooking("batch-1", {
          checked: [1],
          timers: [
            { endsAt: now - 60_000, step: 0 },
            { endsAt: now + 60_000, step: 1 },
          ],
        });
        yield* Effect.gen(function* () {
          yield* SavedCooking.changes({ person: sam }).pipe(
            Stream.filter(AsyncResult.isSuccess),
            Stream.filter(({ waiting }) => !waiting),
            Stream.runHead
          );
          yield* aMoment;
          expect(Arr.filter([...scheduled.keys()], isTimer)).toStrictEqual([
            timerId(0),
          ]);
        }).pipe(Effect.provide(launch()));
      })
    );

    it.effect("what waits goes when the app comes back to the front", () =>
      Effect.gen(function* () {
        const { launch, network } = yield* signedIn;
        yield* Effect.gen(function* () {
          const outbox = yield* Outbox;
          network.up = false;
          yield* outbox.add({ write: logged({ mealId: "m-1" }) }, "c-1");
          const landed = Effect.map(outbox.current, ({ entries }) =>
            Arr.every(entries, ({ committed }) => committed !== null)
          );
          yield* eventually(landed, false);

          network.up = true;
          yield* inFront(false);
          yield* inFront(true);
          yield* eventually(landed, true);
        }).pipe(Effect.provide(launch()));
      })
    );

    it.effect("nothing of who left is there for the next person", () =>
      Effect.gen(function* () {
        const { files, launch, launched, scheduled, store, widget } =
          yield* signedIn;
        yield* profiled();
        yield* store.set("gloups.language", "fr");
        yield* store.set("gloups.catalog.country", "fr");
        yield* store.set("gloups.ring.celebrated", date);
        files.set("file:///documents/pending/x.jpg", new Uint8Array([1]));
        yield* elsewhere({ mealId: "m-1" });

        yield* Effect.gen(function* () {
          yield* eventually(
            Effect.andThen(
              tick,
              Effect.sync(() => widget.day?.eaten)
            ),
            130
          );
          yield* SavedDay.get({ day: monday });
          const { clear } = yield* Outbox;
          yield* clear;
        }).pipe(Effect.provide(launch()));
        const before = yield* store.keys;
        expect(Arr.some(before, Str.startsWith("gloups.p.sam."))).toBe(true);

        yield* clearPhone.pipe(Effect.provide(launched));

        const keys = yield* store.keys;
        expect(Arr.sort(keys, Order.String)).toStrictEqual([
          "gloups.catalog.country",
          "gloups.language",
        ]);
        expect([files.size, scheduled.size, widget.day]).toStrictEqual([
          0,
          0,
          undefined,
        ]);

        yield* TestClock.adjust("5 seconds").pipe(
          Effect.andThen(aMoment),
          Effect.provide(launch(alex))
        );
        const theirs = yield* store.keys;
        expect(Arr.some(theirs, Str.includes("sam"))).toBe(false);
      })
    );
  }
);
