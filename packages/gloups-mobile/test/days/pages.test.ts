import { expect, layer } from "@effect/vitest";
import { GloupsUI } from "@gloups/client/GloupsUI";
import { Outbox } from "@gloups/client/Outbox";
import { SavedBody } from "@gloups/client/saved";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import { SyncHealth } from "@gloups/domain/Body/SyncHealth.command";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { NoteFast } from "@gloups/domain/Day/NoteFast.command";
import { addDays } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as Component from "effect/ui/Component";
import { Locator, TestHost } from "effect/ui/testing";

import { ActivityPage } from "../../src/pages/activity.ts";
import { DayPage } from "../../src/pages/day.ts";
import { HistoryPage } from "../../src/pages/history.ts";
import { MacroPage } from "../../src/pages/macro.ts";
import { AppRoute } from "../../src/routes.ts";
import { biscuits } from "../catalogue/held.ts";
import { say } from "../kit/bench.ts";
import { date, logged, profiled, sam } from "../sync/journal.ts";
import { eachOf, earlier, tabOn } from "./journal-page.ts";
import { called, written } from "./locate.ts";
import {
  elsewhere,
  launch,
  remembered,
  tell,
  tellBody,
  visited,
  world,
} from "./signed-in.ts";

const rice = called(/^Rice, 130 calories/u);

const known = <E, R>(effect: Effect.Effect<unknown, E, R>) =>
  Effect.gen(function* () {
    const phone = yield* launch;
    yield* profiled();
    yield* effect;

    return phone;
  });

const day = (on: string) =>
  Effect.gen(function* () {
    const phone = yield* known(
      eachOf({ days: [1, 2] }).pipe(
        Effect.andThen(
          tell(
            NoteFast.make({
              day: dayOf(sam, "2026-12-20"),
              fasted: true,
              mealType: "breakfast",
            })
          )
        )
      )
    );
    const Page = Component.provide(DayPage, phone.kept);
    const page = yield* phone.open((h) =>
      Page(h, {
        onEmit: { LeftForToday: () => say("left for today") },
        props: { date: on },
      })
    );

    return { ...phone, ...page };
  });

layer(world, { buildPerTest: true })("a past day", (it) => {
  it.effect("reads as the journal does, with a place for what is missing", () =>
    Effect.gen(function* () {
      const { play, press, shows } = yield* day("2026-12-20");
      yield* shows(rice);
      yield* shows(called("130 calories eaten of 2,406 calories"));
      yield* shows(written("Sunday, December 20"));
      yield* shows(written("Yesterday"));
      yield* shows(written("Breakfast skipped"));
      yield* shows(written("Nothing logged"));
      yield* play.expect(called("I didn’t eat")).toBeAbsent();

      yield* press("Log dinner");
      yield* press("Add a meal to Sunday, December 20");
      yield* press(/^Rice, 130 calories/u);
      expect(visited).toMatchObject([
        { _tag: "Camera", search: { date: "2026-12-20" } },
        { _tag: "Camera", search: { date: "2026-12-20" } },
        {
          _tag: "Meal",
          params: { id: "past-1" },
          search: { date: "2026-12-20" },
        },
      ]);
    })
  );

  it.effect("says so when the goal it counts against does not come", () =>
    Effect.gen(function* () {
      const phone = yield* launch;
      yield* eachOf({ days: [1] });
      const Page = Component.provide(DayPage, phone.kept);
      const { shows } = yield* phone.open((h) =>
        Page(h, {
          onEmit: { LeftForToday: () => say("left for today") },
          props: { date: "2026-12-20" },
        })
      );
      yield* shows(called("The day is loading"));
      yield* TestClock.adjust("3 seconds");
      yield* shows(
        written("This day didn't come through. Try again in a moment.")
      );
      yield* shows(called("Try again"));
      yield* profiled();
      yield* shows(rice);
    })
  );

  it.effect("turns to the ones around it, up to yesterday", () =>
    Effect.gen(function* () {
      const { play, press, shows } = yield* day("2026-12-20");
      yield* shows(called("Go to today"));
      yield* press("Previous day");
      yield* shows(written("Saturday, December 19"));
      yield* shows(written("2 days ago"));
      yield* play.expect(written("Breakfast skipped")).toBeAbsent();
      yield* press("Next day");
      yield* shows(written("Breakfast skipped"));
    })
  );

  it.effect("leaves for today, whatever led to it", () =>
    Effect.gen(function* () {
      const { press, said } = yield* day("2026-12-20");
      yield* press("Go to today");
      expect(said()).toStrictEqual(["left for today"]);
      expect(visited).toStrictEqual([]);
    })
  );

  it.effect("closes on today, which is the tab under it", () =>
    Effect.gen(function* () {
      const { shows } = yield* day(date);
      yield* shows(called("The day is loading"));
      expect(visited).toStrictEqual(["back"]);
    })
  );

  it.effect("shows a meal added to it with no network", () =>
    Effect.gen(function* () {
      const { app, network, shows } = yield* day("2026-12-20");
      yield* shows(rice, 1);
      network.up = false;
      yield* Context.get(app, Outbox).add(
        { write: logged(earlier({ days: 1, mealId: "a" })) },
        "a"
      );
      yield* shows(rice, 2);
    })
  );

  it.effect("says why it is not there, and looks again when asked", () =>
    Effect.gen(function* () {
      const phone = yield* known(eachOf({ days: [1] }));
      phone.network.up = false;
      const Page = Component.provide(DayPage, phone.kept);
      const { press, shows } = yield* phone.open((h) =>
        Page(h, { props: { date: "2026-12-20" } })
      );
      yield* shows(
        written("No network: this day comes back with the connection.")
      );
      phone.network.up = true;
      yield* press("Try again");
      yield* shows(rice);
    })
  );
});

const macro = (key: string) =>
  Effect.gen(function* () {
    const phone = yield* known(elsewhere({ mealId: "m-1" }));
    const Page = Component.provide(MacroPage, phone.kept);

    return yield* phone.open((h) => Page(h, { props: { key } }));
  });

layer(world, { buildPerTest: true })("a macro of today", (it) => {
  it.effect("says how much is left, and which meals brought it", () =>
    Effect.gen(function* () {
      const { press, shows } = yield* macro("carb");
      yield* shows(called(/^Carbs: 28 grams of \d+$/u));
      yield* shows(called("Rice, Lunch, 28 grams"));
      yield* press("What it does");
      yield* shows(written(/^Your body's everyday energy/u));
      yield* press("Rice, Lunch, 28 grams");
      expect(visited).toMatchObject([
        { replaced: { _tag: "Meal", params: { id: "m-1" }, search: { date } } },
      ]);
    })
  );

  it.effect("gives a way out of one there is not", () =>
    Effect.gen(function* () {
      const { shows } = yield* macro("sugar");
      yield* shows(written("Open your day to see the details."));
      yield* shows(called("Close"));
    })
  );
});

/** Two weeks with a watch, one day of them off the wrist. */
const worn = tellBody(
  SyncHealth.make({
    activity: [
      { activeKcal: 620, date, steps: 9000 },
      ...Arr.makeBy(14, (index) => ({
        activeKcal: index === 3 ? 0 : 400,
        date: addDays(date, index - 14),
        steps: 5000,
      })),
    ],
    person: sam,
    weights: [],
  })
);
const activity = <E, R>(effect: Effect.Effect<unknown, E, R>, os = "ios") =>
  Effect.gen(function* () {
    const phone = yield* known(effect);
    const Page = Component.provide(ActivityPage, phone.kept);

    return yield* phone.open((h) => Page(h, {}), { os });
  });

layer(world, { buildPerTest: true })("where the goal comes from", (it) => {
  it.effect("is an addition, and explained once asked", () =>
    Effect.gen(function* () {
      const { play, press, shows } = yield* activity(Effect.void);
      yield* shows(written("Where your 2,406 cal come from"));
      yield* shows(called("Equals your daily goal: 2,406 calories"));
      yield* shows(written("With a watch, your active days raise your goal."));
      yield* shows(written("Never read from Apple Health."));
      yield* play.expect(written(/^Safety floor:/u)).toBeAbsent();
      yield* press("How it's calculated");
      yield* shows(
        written(/^Safety floor: Gloups never sets less than 1,500/u)
      );
      yield* press("Change my goal");
      expect(visited).toMatchObject([{ _tag: "Profile" }]);
    })
  );

  it.effect("says what it leaves out for someone expecting", () =>
    Effect.gen(function* () {
      const { shows } = yield* activity(
        profiled({ expecting: true, sex: "female" })
      );
      yield* shows(
        written(
          "Your daily goal does not count the extra energy you may need: follow your doctor or midwife."
        )
      );
    })
  );

  it.effect("tells what a watch added to it", () =>
    Effect.gen(function* () {
      const { press, shows } = yield* activity(worn);
      yield* shows(written("+ 110 cal to eat"));
      yield* shows(written("620 cal moved of your usual 400 cal"));
      yield* shows(written("Today · 620 cal"));
      yield* shows(written("Days without the watch don't count."));
      yield* press("Thursday, 0 calories");
      yield* shows(written("Thursday · 0 cal, watch not worn"));
    })
  );

  it.effect("reads Health again when asked, and stops saying so", () =>
    Effect.gen(function* () {
      const { play, press, shows } = yield* activity(Effect.void);
      const again = called(/^Read Apple Health again/u);
      yield* press(/^Read Apple Health again/u);
      yield* shows(
        Locator.make("it can be pressed again", (root) =>
          Arr.filter(Locator.all(root, again), ({ props }) =>
            Equal.equals(props?.["accessibilityState"], {
              busy: false,
              disabled: false,
            })
          )
        )
      );
      yield* play.expect(Locator.tag("activityIndicator")).toBeAbsent();
    })
  );

  it.effect("says when an adjustment could not be undone, and takes it", () =>
    Effect.gen(function* () {
      const phone = yield* known(Effect.void);
      const body = yield* Body.use((bodies) => bodies.get(Body.ref(sam)));
      let isUp = false;
      const Page = Component.provide(
        ActivityPage,
        Layer.mergeAll(
          phone.kept,
          SavedBody.toLayer(() =>
            Stream.concat(
              Stream.succeed({
                cursor: 1,
                state: Option.some({ ...body, adjustKcal: -100 }),
              }),
              Stream.never
            )
          ),
          GloupsUI.UndoReview.toLayer(() =>
            isUp
              ? Effect.never
              : Effect.fail({ _tag: "Unknown" as const, commandId: "c" })
          )
        )
      );
      const { play, press, shows } = yield* phone.open((h) => Page(h, {}));
      const failed = written(
        "The server didn't answer. Try again in a moment."
      );
      yield* press("Go back to the previous goal");
      yield* shows(failed);
      isUp = true;
      yield* press("Go back to the previous goal");
      yield* play.expect(failed).toBeAbsent();
    })
  );

  it.effect("promises nothing of a watch where none can be connected", () =>
    Effect.gen(function* () {
      const { play, shows } = yield* activity(Effect.void, "android");
      yield* shows(called("How it's calculated"));
      yield* play
        .expect(written("With a watch, your active days raise your goal."))
        .toBeAbsent();
      yield* play.expect(called(/^Read Apple Health again/u)).toBeAbsent();
    })
  );
});

const history = Effect.gen(function* () {
  const phone = yield* known(
    elsewhere({ mealId: "m-1" }).pipe(
      Effect.andThen(eachOf({ days: [1] })),
      Effect.andThen(eachOf({ days: [2], title: "Soup" })),
      Effect.andThen(remembered(["2026-12-21", "2026-12-20", "2026-12-19"]))
    )
  );
  const Page = Component.provide(HistoryPage, phone.kept);
  const page = yield* phone.open((h) => Page(h, {}));

  return {
    ...phone,
    ...page,
    search: (words: string) =>
      page.play
        .fire(Locator.tag("input"), "input", { value: words })
        .pipe(
          Effect.andThen(TestClock.adjust("1 second")),
          Effect.andThen(TestHost.settle)
        ),
  };
});

layer(world, { buildPerTest: true })("the journal", (it) => {
  it.effect("lists every day, today included, and opens the past ones", () =>
    Effect.gen(function* () {
      const { play, press, shows } = yield* history;
      yield* shows(rice, 2);
      yield* shows(written("Today"));
      yield* play.expect(called(/^Today, /u)).toBeAbsent();
      yield* shows(written("That’s your whole journal."));
      yield* press("Yesterday, 130 out of 2,406 calories");
      expect(visited).toMatchObject([
        { _tag: "Day", params: { date: "2026-12-20" } },
      ]);
    })
  );

  it.effect("finds a meal by its name, or says that there is none", () =>
    Effect.gen(function* () {
      const { search, shows } = yield* history;
      yield* shows(rice, 2);
      yield* search("soup");
      yield* shows(called(/^Soup, 130 calories/u), 1);
      yield* shows(rice, 0);
      yield* search("lasagna");
      yield* shows(written("Nothing found"));
      yield* shows(written("No meal or product mentions “lasagna”."));
      yield* search("");
      yield* shows(rice, 2);
    })
  );

  it.effect("finds a product the phone holds, with no network", () =>
    Effect.gen(function* () {
      const { network, press, search, shows } = yield* history;
      yield* shows(rice, 2);
      network.up = false;
      yield* search("oat");
      yield* shows(written("Oat biscuits"));
      yield* press(/Oat biscuits/u);
      expect(visited).toStrictEqual([
        AppRoute.Product({ search: { barcode: biscuits.barcode } }),
      ]);
    })
  );

  it.effect("is read as it opens, apart from the days under today", () =>
    Effect.gen(function* () {
      const phone = yield* known(eachOf({ days: [1] }));
      yield* remembered(["2026-12-20"]);
      const tab = yield* phone.open(tabOn(phone));
      yield* tab.shows(called(/^Yesterday, 130 calories/u));
      yield* elsewhere(earlier({ days: 2, title: "Soup" }));
      yield* remembered(["2026-12-20", "2026-12-19"]);

      const Page = Component.provide(HistoryPage, phone.kept);
      const page = yield* phone.open((h) => Page(h, {}));
      yield* page.shows(called(/^Soup, 130 calories/u));
    })
  );

  it.effect("says that it needs a network, without calling itself empty", () =>
    Effect.gen(function* () {
      const phone = yield* known(eachOf({ days: [1] }));
      phone.network.up = false;
      const Page = Component.provide(HistoryPage, phone.kept);
      const { play, shows } = yield* phone.open((h) => Page(h, {}));
      yield* shows(
        written(
          "No connection. Your journal lives on the server, it’ll be back when you’re online."
        )
      );
      yield* play.expect(written("Nothing yet")).toBeAbsent();
    })
  );
});
