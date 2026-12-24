import { describe, expect, layer } from "@effect/vitest";
import { type DayState, emptyDay } from "@gloups/domain/Day/Day.state";
import { newMeal } from "@gloups/domain/Day/Meal";
import type { ShoppingItem } from "@gloups/domain/Kitchen/ShoppingItem";
import { planOf } from "@gloups/domain/rules/planned";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";

import { keepLanguageChoice } from "../../src/i18n/choice.ts";
import * as Locales from "../../src/native/services/Locales.ts";
import * as Notifications from "../../src/native/services/Notifications.ts";
import * as Storage from "../../src/native/services/Storage.ts";
import { Reminders, RemindersLive } from "../../src/reminders/Reminders.ts";
import { answers, date, now, rice } from "../sync/journal.ts";

const item = (
  name: string,
  over: Partial<ShoppingItem> = {}
): ShoppingItem => ({
  id: name,
  name,
  quantity: null,
  alternative: null,
  checked: false,
  plannedFor: { date, mealType: "dinner", title: "Omelette" },
  usedFor: null,
  batchId: null,
  weekId: null,
  ...over,
});

const dinner = {
  ...planOf({ title: "Omelette", totalKcal: 400 }),
  mealType: "dinner",
} as const;
const lunch = newMeal({
  id: "m",
  eatenAt: now,
  mealType: "lunch",
  source: "manual",
  title: "Rice",
  model: null,
  spread: 0,
  scale: null,
  photos: [],
  foods: [rice],
});

const today = (
  day: Partial<DayState> = {},
  shopping: readonly ShoppingItem[] = []
) => ({ date, day: { ...emptyDay, ...day }, shopping });

/** A phone, with what it holds and each reminder it was given. */
const phone = (options: Notifications.TestNotifications = {}) => {
  const scheduled = new Map<
    string,
    Notifications.Alert | Notifications.Reminder
  >();
  const given: string[] = [];
  const notifications = Layer.effect(
    Notifications.Notifications,
    Effect.gen(function* () {
      const built = yield* Layer.build(
        Notifications.layerTest({ ...options, scheduled })
      );
      const real = Context.get(built, Notifications.Notifications);

      return Notifications.Notifications.of({
        ...real,
        schedule: (reminder) =>
          Effect.andThen(
            Effect.sync(() => void given.push(reminder.id)),
            real.schedule(reminder)
          ),
      });
    })
  );

  return {
    bodies: () => Arr.map([...scheduled.values()], ({ body }) => body),
    given,
    launch: RemindersLive.pipe(
      Layer.provide(notifications),
      Layer.provide(
        Locales.layerTest([
          { languageCode: "en", languageTag: "en-GB", regionCode: "GB" },
        ])
      )
    ),
    scheduled,
  };
};

const setting = KeyValueStore.KeyValueStore.use((store) =>
  store.get("gloups.reminders")
);
const turnedOn = KeyValueStore.KeyValueStore.use((store) =>
  store.set("gloups.reminders", "on")
);

layer(Storage.layerMemory, { buildPerTest: true })("the reminders", (it) => {
  describe("written for the day", () => {
    it.effect("leave a timer of the kitchen alone, until they sign out", () => {
      const { launch, scheduled } = phone();
      const id = Notifications.timerId(0);

      return Effect.gen(function* () {
        yield* turnedOn;
        scheduled.set(id, {
          at: now + 60_000,
          body: "Roast the chicken",
          href: "/batch/session",
          id,
          title: "Roast chicken: time's up",
        });
        const { clear, sync, turnOff } = yield* Reminders;
        yield* sync(today());
        expect([...scheduled.keys()]).toContain(id);
        expect(scheduled.size).toBe(2);
        yield* turnOff;
        expect([...scheduled.keys()]).toStrictEqual([id]);
        yield* clear;
        expect(scheduled.size).toBe(0);
      }).pipe(Effect.provide(launch));
    });

    it.effect(
      "say what dinner still needs, and that nothing was logged",
      () => {
        const { launch, scheduled } = phone();

        return Effect.gen(function* () {
          yield* turnedOn;
          const { sync } = yield* Reminders;
          yield* sync(
            today({ plans: [dinner] }, [
              item("Eggs"),
              item("Cream"),
              item("Flour"),
              item("Salt", { checked: true }),
              item("Tea", { plannedFor: null }),
              item("Tofu", {
                plannedFor: {
                  date: "2026-12-22",
                  mealType: "dinner",
                  title: "Tofu",
                },
              }),
            ])
          );

          expect([...scheduled.values()]).toStrictEqual([
            {
              id: "gloups.reminder.shopping",
              title: "Omelette tonight",
              body: "You're missing eggs, cream and flour, if you pass a shop.",
              href: "/courses",
              hour: 17,
              minute: 40,
            },
            {
              id: "gloups.reminder.journal",
              title: "Your day is empty",
              body: "A photo is enough, even late: Gloups does the counting.",
              href: "/camera",
              hour: 20,
              minute: 30,
            },
          ]);
        }).pipe(Effect.provide(launch));
      }
    );

    it.effect("go once there is nothing left to say", () => {
      const { bodies, launch } = phone();

      return Effect.gen(function* () {
        yield* turnedOn;
        const { sync } = yield* Reminders;
        yield* sync(today({ plans: [dinner] }, [item("Eggs")]));
        expect(bodies()).toHaveLength(2);

        yield* sync(
          today({ meals: [lunch], plans: [{ ...dinner, doneMealId: "m" }] }, [
            item("Eggs"),
          ])
        );
        expect(bodies()).toStrictEqual([]);
      }).pipe(Effect.provide(launch));
    });

    it.effect("do not nag about a plate that is being read", () => {
      const { bodies, launch } = phone();
      const plate = {
        id: "r",
        mealId: "p",
        aim: {
          _tag: "NewMeal",
          evidence: { _tag: "Words", text: "rice", spoken: false },
        },
        eatenAt: now,
        attempt: 1,
        foods: [],
        failed: null,
      } as const;

      return Effect.gen(function* () {
        yield* turnedOn;
        const { sync } = yield* Reminders;
        yield* sync(today({ reading: [plate] }));
        expect(bodies()).toStrictEqual([]);
        yield* sync(today({ reading: [{ ...plate, failed: "no_food" }] }));
        expect(bodies()).toHaveLength(1);
      }).pipe(Effect.provide(launch));
    });

    it.effect("are left alone while nothing changes", () => {
      const { given, launch } = phone();

      return Effect.gen(function* () {
        yield* turnedOn;
        const { sync } = yield* Reminders;
        yield* Effect.all([sync(today()), sync(today()), sync(today())], {
          concurrency: "unbounded",
        });
        expect(given).toStrictEqual(["gloups.reminder.journal"]);
      }).pipe(Effect.provide(launch));
    });

    it.effect("take the place of any an earlier build named otherwise", () => {
      const { launch, scheduled } = phone();
      scheduled.set("random", {
        id: "random",
        title: "",
        body: "",
        href: "/camera",
        hour: 1,
        minute: 1,
      });

      return Effect.gen(function* () {
        yield* turnedOn;
        const { sync } = yield* Reminders;
        yield* sync(today({ meals: [lunch] }));
        expect(scheduled.size).toBe(0);
      }).pipe(Effect.provide(launch));
    });

    it.effect("follow the language, once it is chosen", () => {
      const { bodies, launch } = phone();

      return Effect.gen(function* () {
        yield* turnedOn;
        const { speakAgain, sync } = yield* Reminders;
        yield* sync(today());
        const before = bodies();
        yield* keepLanguageChoice("fr");
        yield* speakAgain;

        expect(bodies()).toHaveLength(1);
        expect(bodies()).not.toStrictEqual(before);
      }).pipe(Effect.provide(launch));
    });
  });

  describe("turned on and off", () => {
    it.effect("ask the phone, and start with the day it last knew", () => {
      const { bodies, launch } = phone({
        permission: "askable",
        answer: "granted",
      });

      return Effect.gen(function* () {
        const { isOn, sync, turnOn, wasSet } = yield* Reminders;
        yield* sync(today());
        expect(bodies()).toStrictEqual([]);
        yield* wasSet.pipe(answers(false));

        yield* turnOn.pipe(answers(true));
        yield* isOn.pipe(answers(true));
        expect(bodies()).toHaveLength(1);
      }).pipe(Effect.provide(launch));
    });

    it.effect("stay off when the phone refuses, which can be for good", () => {
      const { bodies, launch } = phone({
        permission: "askable",
        answer: "blocked",
      });

      return Effect.gen(function* () {
        const { isBlocked, isOn, sync, turnOn } = yield* Reminders;
        yield* isBlocked.pipe(answers(false));
        yield* sync(today());
        yield* turnOn.pipe(answers(false));
        yield* isOn.pipe(answers(false));
        yield* isBlocked.pipe(answers(true));
        yield* setting.pipe(answers("off"));
        expect(bodies()).toStrictEqual([]);
      }).pipe(Effect.provide(launch));
    });

    it.effect("all go when they are turned off", () => {
      const { bodies, launch } = phone();

      return Effect.gen(function* () {
        const { sync, turnOff, turnOn } = yield* Reminders;
        yield* turnOn;
        yield* sync(today());
        yield* turnOff;
        yield* sync(today({ plans: [dinner] }));
        expect(bodies()).toStrictEqual([]);
        yield* setting.pipe(answers("off"));

        yield* turnOn;
        expect(bodies()).toHaveLength(1);
      }).pipe(Effect.provide(launch));
    });

    it.effect("leave nothing of who signs out", () => {
      const { bodies, launch } = phone();

      return Effect.gen(function* () {
        const { clear, sync, turnOn } = yield* Reminders;
        yield* turnOn;
        yield* sync(today());
        yield* clear;
        expect(bodies()).toStrictEqual([]);
        yield* setting.pipe(answers(undefined));
        yield* turnOn;
        // Of nobody's day, until the next one is told.
        expect(bodies()).toStrictEqual([]);
      }).pipe(Effect.provide(launch));
    });
  });
});
