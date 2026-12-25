import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import { GloupsUI } from "@gloups/client/GloupsUI";
import { Outbox } from "@gloups/client/Outbox";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import { AskEstimate } from "@gloups/domain/Day/AskEstimate.command";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { PlanMeal } from "@gloups/domain/Day/PlanMeal.command";
import { RemoveMeal } from "@gloups/domain/Day/RemoveMeal.command";
import { DAY_MS } from "@gloups/domain/rules/calendar";
import { planOf } from "@gloups/domain/rules/planned";
import { turn } from "@gloups/domain/testing/turns";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { TestHost } from "effect/ui/testing";
import { afterEach, vi } from "vitest";

import {
  agree,
  eventually,
  logged,
  makePhone,
  monday,
  now,
  profiled,
  sam,
  setClock,
} from "../sync/journal.ts";
import { breaks } from "../weights/session.ts";
import { eachOf, tabOn, today } from "./journal-page.ts";
import { called, written } from "./locate.ts";
import {
  elsewhere,
  launch,
  launchOn,
  remembered,
  tell,
  visited,
  world,
} from "./signed-in.ts";

const dinner = PlanMeal.make({
  day: monday,
  mealType: "dinner",
  plan: planOf({ title: "Lentils", totalKcal: 500 }),
});

/** Lets some seconds pass, and the page answer to each. */
const seconds = (count: number) =>
  TestClock.adjust("1 second").pipe(
    Effect.andThen(TestHost.settle),
    Effect.andThen(turn),
    Effect.repeat({ times: count - 1 })
  );

const nothing = Effect.void;

const EXPECTING =
  "Your daily goal does not count the extra energy you may need: follow your doctor or midwife.";

afterEach(() => {
  vi.unstubAllEnvs();
});

layer(world, { buildPerTest: true })("today", (it) => {
  it.effect("says where the day starts when there is nothing in it", () =>
    Effect.gen(function* () {
      const { play, shows } = yield* today(nothing);
      yield* shows(written("Your day starts here"));
      yield* shows(written("cal to eat"));
      yield* play.expect(written("Monday, December 21")).toExist();
      yield* play.expect(called("Offline")).toBeAbsent();
    })
  );

  it.effect("says what the goal leaves out for someone expecting", () =>
    Effect.gen(function* () {
      const { shows } = yield* today(
        profiled({ expecting: true, sex: "female" })
      );
      yield* shows(written(EXPECTING));
      yield* profiled();
      yield* shows(written(EXPECTING), 0);
    })
  );

  it.effect("goes by the phone's clock, wherever the profile was made", () =>
    Effect.gen(function* () {
      vi.stubEnv("TZ", "America/New_York");
      const phone = yield* launch;
      yield* agree;
      yield* profiled({ timeZone: "Europe/Paris" });
      yield* elsewhere({ mealId: "m-1" });
      // Half past nine in the evening here, and tomorrow in Paris.
      yield* TestClock.setTime(Date.UTC(2026, 11, 22, 2, 30));
      const { shows } = yield* phone.open(tabOn(phone));
      yield* shows(written("Monday, December 21"));
      yield* shows(called(/^Rice, 130 calories/u));
      yield* shows(written("How hungry were you today?"));
      const zone = Effect.map(
        Body.use((bodies) => bodies.get(sam)),
        ({ profile }) => profile?.timeZone
      );
      yield* eventually(zone, "America/New_York");
    })
  );

  it.effect("shows what is eaten, also by what others tell the server", () =>
    Effect.gen(function* () {
      const { shows } = yield* today(elsewhere({ mealId: "m-1" }));
      yield* shows(called(/^Rice, 130 calories, lunch at/u));
      yield* elsewhere({ mealId: "m-2", title: "Soup" });
      yield* shows(called(/^Soup, 130 calories, lunch at/u));
      yield* shows(called(/^2,146 calories left of your 2,406/u));
    })
  );

  it.effect("opens a meal, a past day, and adds to that day", () =>
    Effect.gen(function* () {
      const { press, shows } = yield* today(
        elsewhere({ mealId: "m-1" }).pipe(
          Effect.andThen(eachOf({ days: [1] })),
          Effect.andThen(remembered(["2026-12-21", "2026-12-20"]))
        )
      );
      yield* shows(called("Yesterday, 130 calories of 2,406 calories"));
      yield* shows(called(/^Rice, 130 calories, lunch at/u), 2);
      yield* press("Yesterday, 130 calories of 2,406 calories");
      yield* press("Add a meal, Yesterday");
      yield* press("Journal");

      expect(Arr.takeRight(visited, 3)).toMatchObject([
        { _tag: "Day", params: { date: "2026-12-20" } },
        { _tag: "Camera", search: { date: "2026-12-20" } },
        { _tag: "History" },
      ]);
    })
  );

  it.effect("opens a meal on its own day", () =>
    Effect.gen(function* () {
      const { press } = yield* today(
        eachOf({ days: [1] }).pipe(Effect.andThen(remembered(["2026-12-20"])))
      );
      yield* press(/^Rice, 130 calories, lunch at/u);
      expect(visited).toMatchObject([
        {
          _tag: "Meal",
          params: { id: "past-1" },
          search: { date: "2026-12-20" },
        },
      ]);
    })
  );

  it.effect("logs the usual breakfast in one press, and takes it back", () =>
    Effect.gen(function* () {
      const { press, shows } = yield* today(
        eachOf({ days: [1, 2, 3], mealType: "breakfast", title: "Oats" })
      );
      const usual = called("Add your usual breakfast, Oats, 130 calories");
      yield* shows(usual, 1);
      yield* press("Add your usual breakfast, Oats, 130 calories");
      yield* shows(usual, 0);
      // By the clock it would be a lunch: that is said once.
      yield* shows(
        written(
          "Added to breakfast, 130 cal. Filed by what it contains, not by the time: tap the meal’s moment to change it."
        )
      );
      yield* press("Undo");
      yield* shows(usual, 1);
    })
  );

  it.effect("says that breakfast waits when it is logged with no network", () =>
    Effect.gen(function* () {
      const before = yield* today(
        eachOf({ days: [1, 2, 3], mealType: "breakfast", title: "Oats" })
      );
      yield* before.shows(called(/^Add your usual breakfast/u));
      // Long enough for what was read to be kept.
      yield* seconds(3);

      before.network.up = false;
      const phone = yield* launchOn(before.phone);
      const { press, shows } = yield* phone.open(tabOn(phone));
      yield* press("Add your usual breakfast, Oats, 130 calories");
      yield* shows(
        written("Saved: it will go out as soon as you’re back online.")
      );
    })
  );

  it.effect("says when that breakfast could not be taken back", () =>
    Effect.gen(function* () {
      const { press, shows, store } = yield* today(
        eachOf({ days: [1, 2, 3], mealType: "breakfast", title: "Oats" })
      );
      yield* press("Add your usual breakfast, Oats, 130 calories");
      yield* shows(called("Undo"));
      breaks(store);
      yield* press("Undo");
      const device = yield* TestDevice.TestDevice;
      expect(Arr.takeRight(device.log(), 1)).toMatchObject([
        {
          _tag: "Alert",
          title: "The meal is still there, the undo didn’t go through.",
        },
      ]);
    })
  );

  it.effect("says a planned dinner was eaten", () =>
    Effect.gen(function* () {
      const { press, shows } = yield* today(tell(dinner));
      yield* press("Planned dinner, Lentils, 500 calories");
      yield* press("I ate it");
      yield* shows(called(/^Lentils, 500 calories, dinner at/u));
      yield* shows(called("Planned dinner, Lentils, 500 calories"), 0);
    })
  );

  it.effect("takes a planned dinner off the day", () =>
    Effect.gen(function* () {
      const { press, shows } = yield* today(tell(dinner));
      const device = yield* TestDevice.TestDevice;
      yield* press("Planned dinner, Lentils, 500 calories");
      yield* press("Remove this planned meal");
      device.answerAlert("Remove");
      yield* shows(called("Planned dinner, Lentils, 500 calories"), 0);
      yield* shows(called("I ate it"), 0);
    })
  );

  it.effect("keeps a skipped breakfast, and gives the question back", () =>
    Effect.gen(function* () {
      const { press, shows } = yield* today(eachOf({ days: [1] }));
      yield* press("I didn’t eat");
      yield* shows(written("Breakfast skipped"));
      yield* press("Undo, breakfast skipped");
      yield* shows(written("No breakfast logged"));
    })
  );

  it.effect("shows a meal of a day this phone never read", () =>
    Effect.gen(function* () {
      const before = yield* today(nothing);
      yield* before.shows(written("Your day starts here"));
      yield* seconds(3);

      before.network.up = false;
      yield* TestClock.setTime(now + DAY_MS);
      const phone = yield* launchOn(before.phone);
      yield* Context.get(phone.app, Outbox).add({
        write: logged({
          day: dayOf(sam, "2026-12-22"),
          eatenAt: now + DAY_MS,
          mealId: "m-1",
        }),
      });
      const { shows } = yield* phone.open(tabOn(phone));
      yield* shows(called(/^Rice, 130 calories, lunch at/u));
      yield* shows(written("Offline"));
    })
  );

  it.effect("tells of the meals that wait when nothing can be drawn", () =>
    Effect.gen(function* () {
      yield* setClock;
      const owned = yield* makePhone;
      yield* Effect.scoped(
        Effect.gen(function* () {
          const before = yield* launchOn(owned);
          yield* profiled();
          const { shows } = yield* before.open(tabOn(before));
          yield* shows(written("Your day starts here"));
          yield* seconds(3);
        })
      );

      // What was read is let go of after a week. The app is closed meanwhile:
      // open, each of its timers would ring for each second of it.
      owned.network.up = false;
      yield* TestClock.setTime(now + 8 * DAY_MS);
      const phone = yield* launchOn(owned);
      yield* Context.get(phone.app, Outbox).add({
        write: logged({
          day: dayOf(sam, "2026-12-29"),
          eatenAt: now + 8 * DAY_MS,
          mealId: "m-1",
        }),
      });
      const { shows } = yield* phone.open(tabOn(phone));
      yield* shows(written("Your day didn't load"));
      yield* shows(written("1 meal waiting"));
    })
  );

  it.effect("shows a meal logged with no network, and the banner to it", () =>
    Effect.gen(function* () {
      const { app, network, press, shows } = yield* today(nothing);
      yield* shows(written("Your day starts here"));
      network.up = false;
      yield* Context.get(app, Outbox).add(
        { write: logged({ mealId: "m-1" }) },
        "c-1"
      );
      yield* Context.get(app, Outbox).add(
        { write: logged({ mealId: "m-2" }) },
        "c-2"
      );
      yield* shows(called(/^Rice, 130 calories, lunch at/u), 2);
      yield* shows(written("2 meals waiting"));

      const device = yield* TestDevice.TestDevice;
      yield* press("Forget this meal");
      device.answerAlert("Forget");
      yield* shows(written("1 meal waiting"));

      network.up = true;
      yield* press("Send now");
      yield* shows(written("1 meal waiting"), 0);
      yield* shows(called(/^Rice, 130 calories, lunch at/u), 1);
    })
  );

  it.effect("tells of a meal the server refused, until it was read", () =>
    Effect.gen(function* () {
      const { app, press, shows } = yield* today(nothing);
      yield* Context.get(app, Outbox).add(
        {
          write: RemoveMeal.make({
            day: dayOf(sam, "not a day"),
            mealId: "m-1",
          }),
        },
        "c-1"
      );
      yield* shows(written("A change couldn't go out"));
      yield* press("Got it");
      yield* shows(written("A change couldn't go out"), 0);
    })
  );

  it.effect("holds a plate being read where its meal will be", () =>
    Effect.gen(function* () {
      const { app, network, press, shows } = yield* today(nothing);
      network.up = false;
      yield* Context.get(app, Outbox).add(
        {
          write: AskEstimate.make({
            aim: {
              _tag: "NewMeal",
              evidence: {
                _tag: "Words",
                spoken: false,
                text: "a bowl of rice",
              },
            },
            day: monday,
            eatenAt: now,
            language: "en",
            mealId: "m-1",
            readingId: "r-1",
          }),
        },
        "c-1"
      );
      yield* shows(called("“a bowl of rice”, Waiting for a connection"));
      yield* press("“a bowl of rice”, Waiting for a connection");
      expect(Arr.last(visited)).toMatchObject({
        value: { _tag: "Log", search: { meal: "m-1" } },
      });
    })
  );

  it.effect("says it is offline once that has lasted, over the saved day", () =>
    Effect.gen(function* () {
      const phone = yield* launch;
      yield* profiled();
      yield* elsewhere({ mealId: "m-1" });
      const rice = called(/^Rice, 130 calories, lunch at/u);
      const { shows } = yield* phone.open(tabOn(phone));
      yield* shows(rice);

      phone.network.up = false;
      yield* GloupsUI.DaySheet.invalidate({ key: monday }).pipe(
        Effect.provide(phone.app)
      );
      yield* TestHost.settle;
      yield* shows(written("Offline"), 0);
      yield* seconds(12);
      yield* shows(written("Offline"));
      yield* shows(rice);

      phone.network.up = true;
      yield* seconds(6);
      yield* shows(written("Offline"), 0);
    })
  );

  it.effect("says why there is no day, and looks again when asked", () =>
    Effect.gen(function* () {
      const phone = yield* launch;
      yield* profiled();
      phone.network.up = false;
      const { press, shows } = yield* phone.open(tabOn(phone));
      yield* shows(written("Your day didn't load"));
      phone.network.up = true;
      yield* press("Try again");
      yield* shows(written("Your day starts here"));
    })
  );

  it.effect("tells what waits when it was closed before it had a goal", () =>
    Effect.gen(function* () {
      const before = yield* launch;
      const first = yield* before.open(tabOn(before));
      yield* first.shows(called("Loading your day"));
      yield* seconds(2);

      before.network.up = false;
      const phone = yield* launchOn(before.phone);
      yield* Context.get(phone.app, Outbox).add({
        write: logged({ mealId: "m-1" }),
      });
      const { press, shows } = yield* phone.open(tabOn(phone));
      yield* shows(called("Loading your day"));
      yield* shows(written("1 meal waiting"));
      yield* seconds(4);
      yield* shows(
        written("No connection. Your meals will go out as soon as it's back.")
      );
      yield* shows(written("1 meal waiting"));

      yield* profiled();
      before.network.up = true;
      yield* press("Try again");
      yield* shows(called(/^Rice, 130 calories/u));
    })
  );

  it.effect("offers the kitchen while the evening is open", () =>
    Effect.gen(function* () {
      const page = yield* today(elsewhere({ mealId: "m-1" }));
      const offer = called("Nothing planned tonight, see ideas");
      yield* page.play.expect(offer).toBeAbsent();
      yield* TestClock.adjust("8 hours");
      yield* page.shows(offer);
      yield* page.press("Nothing planned tonight, see ideas");
      expect(page.said()).toStrictEqual(["kitchen"]);
    })
  );

  it.effect("starts another day at midnight", () =>
    Effect.gen(function* () {
      const { shows } = yield* today(elsewhere({ mealId: "m-1" }));
      yield* shows(called(/^Rice, 130 calories, lunch at/u), 1);
      yield* TestClock.adjust("1 day");
      yield* shows(written("Tuesday, December 22"));
      yield* shows(called("Yesterday, 130 calories of 2,406 calories"));
    })
  );
});
