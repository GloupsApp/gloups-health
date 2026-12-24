import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { LogMeal } from "@gloups/domain/Day/LogMeal.command";
import type { WeighIn } from "@gloups/domain/rules/body";
import { addDays } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Order from "effect/Order";
import * as TestClock from "effect/testing/TestClock";
import { Locator } from "effect/ui/testing";

import { t } from "../../src/i18n/index.ts";
import type { Look } from "../../src/kit/theme.ts";
import type { WeightReading } from "../../src/native/services/HealthStore.ts";
import { ProgressTab } from "../../src/pages/tabs/Progress.ts";
import { AppRoute } from "../../src/routes.ts";
import { HealthSync } from "../../src/sync/HealthSync.ts";
import { labelled } from "../kit/bench.ts";
import {
  aMoment,
  date,
  eventually,
  makePhone,
  now,
  rice,
  sam,
} from "../sync/journal.ts";
import { plain } from "./reports.ts";
import { breaks, onPage, phone, unweighed, weighed } from "./session.ts";

const page = (h: Look<never>) => ProgressTab(h, {});

type Phone = Effect.Success<typeof makePhone>;

/** The label of what a screen reader finds, whatever its spaces. */
const heard = (words: RegExp) =>
  Locator.make(`heard ${words}`, (root) =>
    Arr.filter(Locator.elements(root), ({ props }) => {
      const label = props?.["accessibilityLabel"];

      return typeof label === "string" && words.test(plain(label));
    })
  );

/** The readings of the journal, newest first, as `kg source`. */
const held = Effect.flatMap(Body, (bodies) =>
  Effect.map(bodies.get(sam), ({ weighIns }) =>
    Arr.map(
      Arr.sort(
        weighIns,
        Order.mapInput(Order.flip(Order.Number), ({ at }: WeighIn) => at)
      ),
      ({ kg, source }) => `${kg.toFixed(1)} ${source}`
    )
  )
);

/** Reads Health again, as the app does by itself. */
const sync = HealthSync.use(({ read }) => read({ force: true }));

const eat = (day: string, kcal: number) =>
  Effect.gen(function* () {
    const days = yield* Day;
    yield* days
      .send(
        LogMeal.make({
          day: dayOf(sam, day),
          eatenAt: Date.parse(`${day}T11:00:00Z`),
          items: [{ ...rice, portion: { ...rice.portion, kcal } }],
          mealId: `m-${day}`,
          mealType: "lunch",
          photos: [],
          source: "manual",
          spread: 0,
          title: "Rice",
        })
      )
      .pipe(Effect.provideService(CurrentPerson, { personId: sam }));
  });

layer(phone, { buildPerTest: true })("the progress page", (it) => {
  it.effect("tells the weight, how it moved and when the target comes", () =>
    onPage(page, { seed: weighed(28) }, ({ play, shows, visited, tap }) =>
      Effect.gen(function* () {
        yield* shows(Locator.text("Progress"));
        const words = plain(play.root.text());

        expect(words).toContain("73.3 kg");
        expect(words).toContain("Average weight · weigh-in on Dec 21: 73.1 kg");
        expect(words).toMatch(/You reach 70 kg .+ at this pace\./u);
        expect(words).toContain("Your weigh-ins28");

        yield* play.expect(heard(/^Weight curve/u)).toExist();
        yield* play.fire(heard(/^Weight curve/u), "press", { x: 0, y: 0 });
        yield* tap("Coach");
        yield* tap("Calculations and sources");
        expect(visited()).toMatchObject([
          AppRoute.Weight(),
          AppRoute.Coach({ search: {} }),
          AppRoute.Sources(),
        ]);
      })
    )
  );

  it.effect("speaks French to whoever does", () =>
    onPage(
      page,
      { around: { language: "fr" }, seed: weighed(28) },
      ({ play, shows }) =>
        Effect.gen(function* () {
          yield* shows(Locator.text("Progrès"));
          expect(plain(play.root.text())).toContain("73,3 kg");
        })
    )
  );

  it.effect("counts against no goal while it does not know theirs", () =>
    onPage(page, {}, ({ play, shows }) =>
      Effect.gen(function* () {
        yield* Effect.repeat(aMoment, { times: 2 });
        yield* shows(Locator.tag("activityIndicator"));
        yield* play.expect(Locator.text("Your week")).toBeAbsent();

        // A spinner for ever would leave them no way out.
        yield* TestClock.adjust("3 seconds");
        yield* shows(labelled("Try again"));
      })
    )
  );

  it.effect("says what is missing to someone who never weighed in", () =>
    onPage(page, { seed: unweighed }, ({ play, shows }) =>
      Effect.gen(function* () {
        yield* shows(Locator.text("3 more weigh-ins to draw your path"));
        yield* play.expect(heard(/^Weight curve/u)).toBeAbsent();
        yield* play.expect(heard(/weigh-ins/u)).toBeAbsent();
        yield* play.expect(labelled("Why your weight moves")).toBeAbsent();
      })
    )
  );

  it.effect("keeps a weight typed here, and writes it to Health once", () => {
    const weights: WeightReading[] = [];

    return onPage(
      page,
      { seed: weighed(28), weights },
      ({ hides, play, props, shows, tap, type }) =>
        Effect.gen(function* () {
          yield* tap("Log my weigh-in");
          const field = labelled("Weight in kilos");
          yield* type(field, "12");
          expect(props(labelled("Save"))).toMatchObject({
            accessibilityState: { disabled: true },
          });
          yield* type(field, "72,4");
          yield* tap("Save");
          yield* hides(field);

          yield* shows(heard(/Your weigh-ins, 28/u));
          yield* eventually(Effect.map(held, Arr.take(1)), ["72.4 manual"]);
          expect(weights).toStrictEqual([{ at: now, kg: 72.4 }]);

          // Health gives it back: it is the same reading.
          yield* sync;
          yield* eventually(Effect.map(held, Arr.length), 28);
          yield* play.expect(labelled("Log my weigh-in")).toExist();
        })
    );
  });

  it.effect("moves with no network, from a weight typed meanwhile", () =>
    onPage(
      page,
      { seed: weighed(28) },
      ({ held: { network }, hides, play, shows, tap, type }) =>
        Effect.gen(function* () {
          yield* tap("Log my weigh-in");
          network.up = false;
          yield* type(labelled("Weight in kilos"), "60");
          yield* tap("Save");
          yield* hides(labelled("Weight in kilos"));
          yield* shows(heard(/Weigh-in on Dec 21, 60.0 kilos/u));
          expect(plain(play.root.text())).toContain("weigh-in on Dec 21: 60.0");
          yield* eventually(Effect.map(held, Arr.take(1)), ["73.1 manual"]);
        })
    )
  );

  it.effect("says so when the phone could not keep the weight", () =>
    onPage(
      page,
      { seed: weighed(2) },
      ({ held: { store }, shows, tap, type }) =>
        Effect.gen(function* () {
          yield* tap("Log my weigh-in");
          breaks(store);
          yield* type(labelled("Weight in kilos"), "72");
          yield* tap("Save");
          yield* shows(Locator.text(/^The weigh-in didn't go through/u));
          yield* shows(labelled("Weight in kilos"));
        })
    )
  );

  it.effect(
    "takes a reading off for good, and puts it back when undone",
    () => {
      const weights: WeightReading[] = [{ at: now, kg: 73.1 }];

      return onPage(
        page,
        { seed: weighed(3), weights },
        ({ hides, play, shows, tap }) =>
          Effect.gen(function* () {
            yield* tap("Your weigh-ins, 3");
            yield* play.fire(
              labelled("Weigh-in on Monday, December 21, 74.9 kilos, editable"),
              "accessibilityAction",
              { actionName: "delete" }
            );
            yield* shows(Locator.text("Weigh-in deleted"));
            yield* shows(labelled("Your weigh-ins, 2"));
            yield* eventually(Effect.map(held, Arr.length), 2);

            // Health still holds one at this instant: it does not come back.
            yield* sync;
            yield* eventually(Effect.map(held, Arr.length), 2);

            yield* tap("Undo");
            yield* shows(labelled("Your weigh-ins, 3"));
            yield* hides(Locator.text("Weigh-in deleted"));
            yield* eventually(Effect.map(held, Arr.take(1)), ["74.9 manual"]);
            yield* sync;
            yield* eventually(Effect.map(held, Arr.take(1)), ["74.9 manual"]);
          })
      );
    }
  );

  it.effect("says when a reading could not be put back", () =>
    onPage(
      page,
      { seed: weighed(3) },
      ({ held: { store }, play, shows, tap }) =>
        Effect.gen(function* () {
          yield* tap("Your weigh-ins, 3");
          yield* play.fire(
            labelled("Weigh-in on Monday, December 21, 74.9 kilos, editable"),
            "accessibilityAction",
            { actionName: "delete" }
          );
          yield* shows(Locator.text("Weigh-in deleted"));
          breaks(store);
          yield* tap("Undo");
          const device = yield* TestDevice.TestDevice;
          expect(Arr.takeRight(device.log(), 1)).toMatchObject([
            {
              _tag: "Alert",
              title: t("en", "home.progress.weighIns.notRestored"),
            },
          ]);
        })
    )
  );

  it.effect("puts a reading right, whatever Health still says", () => {
    const weights: WeightReading[] = [{ at: now, kg: 74.9 }];

    return onPage(
      page,
      { seed: weighed(3), weights },
      ({ hides, play, shows, tap, type }) =>
        Effect.gen(function* () {
          yield* tap("Your weigh-ins, 3");
          yield* tap("Weigh-in on Monday, December 21, 74.9 kilos, editable");
          yield* play.fire(
            Locator.inside(Locator.tag("modal"), labelled("Correct")),
            "press",
            { x: 0, y: 0 }
          );
          yield* shows(
            Locator.text("Correct the weigh-in on Monday, December 21")
          );
          const field = labelled("Weight in kilos");
          yield* type(field, "71,2");
          yield* play.fire(field, "endEditing", { value: "71,2" });
          yield* tap("Save");
          yield* hides(field);
          yield* shows(
            labelled("Weigh-in on Monday, December 21, 71.2 kilos, editable")
          );
          yield* eventually(Effect.map(held, Arr.take(1)), ["71.2 manual"]);
          yield* sync;
          yield* eventually(Effect.map(held, Arr.take(1)), ["71.2 manual"]);
        })
    );
  });

  it.effect("leaves a reading of Health to Health", () => {
    const weights: WeightReading[] = [{ at: now, kg: 73.1 }];

    return onPage(page, { seed: unweighed, weights }, ({ play, shows, tap }) =>
      Effect.gen(function* () {
        yield* sync;
        yield* tap("Your weigh-ins, 1");
        yield* tap("Weigh-in on Monday, December 21, 73.1 kilos, from Health");
        yield* shows(Locator.text(/^This weigh-in comes from Health/u));
        yield* play.expect(labelled("Delete")).toBeAbsent();
        yield* play.expect(labelled("Correct")).toBeAbsent();
      })
    );
  });

  it.effect("lists five readings, then a year of them", () =>
    onPage(page, { seed: weighed(400) }, ({ play, tap }) =>
      Effect.gen(function* () {
        const rows = heard(/^Weigh-in on/u);
        yield* tap("Your weigh-ins, 366");
        yield* play.expect(rows).toHaveCount(5);
        yield* tap("See all 366 weigh-ins");
        yield* play.expect(rows).toHaveCount(366);
        yield* tap("See fewer weigh-ins");
        yield* play.expect(rows).toHaveCount(5);
      })
    )
  );

  it.effect("shows the week, and asks the coach about the macros", () =>
    onPage(
      page,
      {
        seed: Effect.all(
          [weighed(28), eat(date, 900), eat(addDays(date, -1), 700)],
          { concurrency: 1 }
        ),
      },
      ({ play, shows, tap, visited }) =>
        Effect.gen(function* () {
          yield* tap("Your week");
          // It is Monday: the week just gone, first.
          yield* shows(Locator.text("Too few days logged for a summary."));
          yield* play.expect(labelled("Protein")).toBeAbsent();
          expect(plain(play.root.text())).toContain("Your week of Dec 14");
          yield* tap("Ask the coach");
          expect(visited()).toMatchObject([
            { search: { ask: /How has my weight/u } },
          ]);
        })
    )
  );

  it.effect.each([
    {
      loses: ({ network }: Phone) => {
        network.up = false;
      },
      says: "No network. Your progress comes back with the connection.",
    },
    {
      loses: ({ network }: Phone) => {
        network.behind = true;
      },
      says: "Couldn't load your progress.",
    },
  ])("says why it cannot be read, and tries again: $says", ({ loses, says }) =>
    Effect.gen(function* () {
      const on = yield* makePhone;
      loses(on);
      yield* onPage(page, { on, seed: weighed(28) }, ({ shows, tap }) =>
        Effect.gen(function* () {
          yield* shows(Locator.text(says));
          Object.assign(on.network, { behind: false, up: true });
          yield* tap("Try again");
          yield* shows(Locator.text(/^Average weight/u));
        })
      );
    })
  );

  it.effect.each([
    {
      loses: ({ network }: Phone) => {
        network.up = false;
      },
      says: "No network: your progress as of your last visit.",
    },
    {
      loses: ({ network }: Phone) => {
        network.behind = true;
      },
      says: "The server didn't answer: your progress as of your last visit.",
    },
  ])("starts from the last visit, and says why: $says", ({ loses, says }) =>
    Effect.gen(function* () {
      const on = yield* makePhone;
      yield* onPage(page, { on, seed: weighed(28) }, ({ play, shows }) =>
        Effect.gen(function* () {
          yield* shows(heard(/^Weight curve/u));
          yield* play.expect(Locator.text(/last visit/u)).toBeAbsent();
          yield* TestClock.adjust("3 seconds");
        })
      );
      loses(on);
      yield* onPage(page, { on }, ({ hides, play, shows }) =>
        Effect.gen(function* () {
          yield* shows(heard(/^Weight curve/u));
          yield* shows(Locator.text(says));
          // It asks again every few seconds, and does not change its mind.
          yield* TestClock.adjust("12 seconds");
          yield* play.expect(Locator.text(says)).toExist();
          Object.assign(on.network, { behind: false, up: true });
          yield* hides(Locator.text(/last visit/u));
        })
      );
    })
  );

  it.effect("goes into a month nobody read yet with no network", () =>
    Effect.gen(function* () {
      const on = yield* makePhone;
      yield* onPage(page, { on, seed: weighed(28) }, () => Effect.void);
      yield* TestClock.setTime(Date.UTC(2026, 11, 27, 11));
      yield* onPage(page, { on }, ({ shows }) =>
        Effect.gen(function* () {
          yield* shows(heard(/^Weight curve/u));
          yield* TestClock.adjust("3 seconds");
        })
      );

      // Tomorrow is read too, and it is in January.
      on.network.up = false;
      yield* TestClock.setTime(Date.UTC(2026, 11, 31, 11));
      yield* onPage(page, { on }, ({ shows }) =>
        Effect.gen(function* () {
          yield* shows(heard(/^Weight curve/u));
          yield* shows(Locator.text(/as of your last visit/u));
        })
      );
    })
  );

  it.effect("reads it all again when pulled", () =>
    onPage(page, { seed: weighed(28) }, ({ held: { network }, play, shows }) =>
      Effect.gen(function* () {
        const control = Locator.tag("refreshControl");
        yield* shows(control);
        network.sent.length = 0;
        yield* play.fire(control, "refresh", {});
        yield* shows(heard(/^Weight curve/u));

        expect(network.sent).toContain("BodySheet.snapshot");
        expect(network.sent).toContain("Habits.snapshot");
        expect(network.sent).toContain("MonthBook.snapshot");
        expect(play.root.get(control).props).toMatchObject({ value: false });
      })
    )
  );
});
