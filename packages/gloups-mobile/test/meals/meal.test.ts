import { TestDevice } from "@effect/ui-native/testing";
import { expect, it } from "@effect/vitest";
import { Outbox } from "@gloups/client/Outbox";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { Favorites } from "@gloups/domain/Kitchen/Favorites.aggregate";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import { Locator, TestHost } from "effect/ui/testing";

import { MealPage } from "../../src/pages/meal.ts";
import { AppRoute } from "../../src/routes.ts";
import { labelled } from "../kit/bench.ts";
import { date, eventually, logged, now, sam } from "../sync/journal.ts";
import { chicken, rice } from "./foods.ts";
import { elsewhere, first, onPhone, openIn, today } from "./phone.ts";

const text = Locator.text;
const touch = { x: 0, y: 0 };
const DAY = 86_400_000;

const dinner = {
  items: [rice, chicken],
  mealId: "m1",
  photos: ["sam/m1/0.jpg", "sam/m1/1.jpg"],
  title: "Chicken curry",
};

/** On Android, where the page draws its own menu: a test can press it. */
const page = (search: { readonly date?: string } = { date }) =>
  openIn({ os: "android" })((h) =>
    MealPage(h, { props: { id: "m1", ...search } })
  );

const titles = Effect.map(today, ({ meals }) =>
  Arr.map(meals, ({ title }) => title)
);
const quantities = Effect.map(today, ({ meals }) =>
  Arr.flatMap(meals, ({ items }) =>
    Arr.map(items, ({ portion }) => portion.quantity)
  )
);

it.effect("a meal is put right line by line, and each change is kept", () =>
  onPhone(({ visited }) =>
    Effect.gen(function* () {
      yield* elsewhere(dinner);
      const { play, press, shows } = yield* page();
      yield* shows(text("438"));
      yield* play.expect(text("2 photos")).toExist();
      yield* press("See the 2 photos");

      yield* press("Show the details of Basmati rice");
      yield* press("More");
      yield* shows(text("190 g"));
      yield* press("Replace Basmati rice with Brown rice");
      yield* shows(text("Brown rice"));
      yield* press("Split off, make Brown rice a separate meal");
      yield* shows(text("198"));
      yield* eventually(titles, ["Chicken curry", "Brown rice"]);
      yield* eventually(quantities, [120, 190]);
      expect(visited).toStrictEqual([
        AppRoute.Photo({
          params: { id: "m1" },
          search: { photos: dinner.photos },
        }),
      ]);
    })
  )
);

it.effect(
  "a change made with no network shows at once, and is sent later",
  () =>
    onPhone(({ network }) =>
      Effect.gen(function* () {
        yield* elsewhere(dinner);
        const { press, shows } = yield* page();
        yield* shows(text("438"));
        network.up = false;
        yield* press("Show the details of Basmati rice");
        yield* press("Less");
        yield* shows(text("170 g"));
        yield* eventually(quantities, [180, 120]);

        network.up = true;
        yield* Outbox.use(({ retry }) => retry);
        yield* eventually(quantities, [170, 120]);
      })
    )
);

it.effect("a meal had again with no network lands once there is one", () =>
  onPhone(({ network }) =>
    Effect.gen(function* () {
      yield* Day.use((days) =>
        days.send(
          logged({
            ...dinner,
            day: dayOf(sam, "2026-12-20"),
            eatenAt: now - DAY,
          })
        )
      ).pipe(Effect.provideService(CurrentPerson, { personId: sam }));
      const { press, shows } = yield* page({ date: "2026-12-20" });
      yield* shows(text("438"));
      network.up = false;
      yield* press("Add to today’s lunch");
      yield* eventually(
        Outbox.use(({ current }) =>
          Effect.map(current, ({ entries }) => entries.length)
        ),
        1
      );
      yield* titles.pipe(Effect.map((all) => expect(all).toStrictEqual([])));

      network.up = true;
      yield* Outbox.use(({ retry }) => retry);
      yield* eventually(titles, ["Chicken curry"]);
      yield* eventually(quantities, [180, 120]);
    })
  )
);

it.effect("a meal that moves to yesterday stays on the screen", () =>
  onPhone(() =>
    Effect.gen(function* () {
      yield* elsewhere(dinner);
      const { play, press, shows } = yield* page();
      yield* shows(text("438"));
      yield* press("Lunch · 12:00\u00A0PM, change the moment");
      yield* press("Log this meal yesterday");
      // The sheet that moved it is still open over it.
      yield* shows(labelled("Yesterday, the chosen day"));
      yield* play.expect(text("438")).toExist();
      yield* play
        .expect(labelled("Lunch · yesterday 12:00\u00A0PM, change the moment"))
        .toExist();
      yield* eventually(titles, []);

      // It is not of today any more: it can be had again.
      yield* press("OK");
      yield* press("Add to today’s lunch");
      yield* shows(text("Added to lunch, 438\u00A0cal"));
      yield* eventually(titles, ["Chicken curry"]);
    })
  )
);

it.effect("it is kept as a favourite, with or without its foods", () =>
  onPhone(() =>
    Effect.gen(function* () {
      yield* elsewhere(dinner);
      const pinned = Effect.map(
        Favorites.use((all) => all.get(sam)),
        ({ favorites }) =>
          Arr.map(favorites, ({ kind, title }) => [kind, title])
      );
      const { play, press, shows } = yield* page();
      yield* shows(text("438"));
      yield* press("More actions");
      yield* play.fire(text("Keep as a favorite"), "press", touch);
      yield* press("Show the details of Basmati rice");
      // The second press comes before the star is drawn as kept.
      const star = play.root.get(labelled("Keep Basmati rice as a favorite"));
      star.fire("press", touch);
      star.fire("press", touch);
      yield* shows(labelled("Remove Basmati rice from favorites"));
      yield* eventually(pinned, [
        ["meal", "Chicken curry"],
        ["food", "Basmati rice"],
      ]);

      yield* press("Remove Basmati rice from favorites");
      yield* press("More actions");
      yield* play.fire(text("Remove from favorites"), "press", touch);
      yield* eventually(pinned, []);
    })
  )
);

it.effect("it is deleted once the person confirms, and can come back", () =>
  onPhone(({ played, visited }) =>
    Effect.gen(function* () {
      yield* elsewhere(dinner);
      const device = yield* TestDevice.TestDevice;
      const { play, press, shows } = yield* page();
      yield* shows(text("438"));
      const deleting = Effect.andThen(
        press("More actions"),
        play.fire(text("Delete the meal"), "press", touch)
      );
      const answer = (button: string) =>
        Effect.andThen(
          Effect.sync(() => {
            device.answerAlert(button);
          }),
          TestHost.settle
        );

      yield* deleting;
      yield* answer("Cancel");
      yield* play.expect(text("438")).toExist();

      yield* deleting;
      yield* answer("Delete");
      yield* shows(text("Meal deleted"));
      // Its sheet is still closing.
      yield* play.expect(text("438")).toExist();
      expect([played, visited]).toStrictEqual([["warning"], ["back"]]);
      yield* eventually(titles, []);
      yield* play.fire(first(text("Undo")), "press", touch);
      yield* eventually(titles, ["Chicken curry"]);
    })
  )
);

it.effect("the coach is asked in words the person sends", () =>
  onPhone(({ visited }) =>
    Effect.gen(function* () {
      yield* elsewhere(dinner);
      const { play, press, shows } = yield* page();
      yield* shows(text("438"));
      yield* press("More actions");
      yield* play.fire(text("Ask the coach"), "press", touch);
      expect(visited).toStrictEqual([
        AppRoute.Coach({
          search: {
            ask: "What do you think of my meal “Chicken curry”, 438\u00A0cal, for my day?",
          },
        }),
      ]);
    })
  )
);

it.effect("a sentence corrects it, and the button says so meanwhile", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      yield* elsewhere(dinner);
      const { play, press, props, shows } = yield* page();
      yield* shows(text("438"));
      yield* press("More actions");
      yield* play.fire(text("Correct in a sentence"), "press", touch);
      yield* press("Smaller");
      yield* shows(Locator.tag("activityIndicator"));
      expect(props(labelled("More actions"))).toMatchObject({
        accessibilityState: { busy: true, disabled: true },
      });
      // The meal stays as it was until the answer.
      yield* play.expect(text("438")).toExist();
      yield* model.ends({ foods: [chicken], title: "Chicken" });
      yield* shows(text("198"));
    })
  )
);

it.effect("a sentence is sent by a button that never scrolls away", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      yield* elsewhere(dinner);
      const { play, press, shows } = yield* page();
      yield* shows(text("438"));
      yield* press("More actions");
      yield* play.fire(text("Correct in a sentence"), "press", touch);
      const send = labelled("Recalculate");
      yield* play.expect(send).toExist();
      yield* play
        .expect(Locator.inside(Locator.tag("scroll"), send))
        .toBeAbsent();
      // Only what belongs to the sentence is left on the page.
      yield* play.expect(labelled("More actions")).toBeAbsent();

      yield* play.fire(labelled("Your correction"), "input", {
        value: "no rice",
      });
      yield* press("Recalculate");
      yield* eventually(
        Effect.sync(() => model.asked),
        ["correct: no rice"]
      );
      yield* shows(labelled("More actions"));
    })
  )
);

it.effect("a meal changed while a sentence was read keeps the change", () =>
  onPhone(({ model, network }) =>
    Effect.gen(function* () {
      yield* elsewhere(dinner);
      const { play, press, shows } = yield* page();
      yield* shows(text("438"));
      yield* press("More actions");
      yield* play.fire(text("Correct in a sentence"), "press", touch);
      yield* press("Smaller");
      yield* eventually(
        Effect.sync(() => model.asked),
        ["correct: smaller"]
      );

      network.up = false;
      yield* press("Show the details of Basmati rice");
      yield* press("Less");
      yield* shows(text("170 g"));
      network.up = true;
      yield* Outbox.use(({ retry }) => retry);
      yield* eventually(quantities, [170, 120]);

      yield* model.ends({ foods: [chicken], title: "Chicken" });
      yield* shows(text(/your changes stayed/u));
      yield* eventually(quantities, [170, 120]);
      yield* eventually(titles, ["Chicken curry"]);
      yield* eventually(
        Effect.map(today, ({ reading }) => reading.length),
        0
      );
    })
  )
);

it.effect(
  "one that is gone says so, and one opened by an old link is found",
  () =>
    onPhone(({ visited }) =>
      Effect.gen(function* () {
        yield* Effect.scoped(
          Effect.gen(function* () {
            const { press, shows } = yield* page();
            yield* shows(text("This meal is gone"));
            yield* press("Back to the journal");
            expect(visited).toStrictEqual(["back"]);
          })
        );

        yield* elsewhere({
          ...dinner,
          day: dayOf(sam, "2026-12-18"),
          eatenAt: now - 3 * DAY,
        });
        yield* eventually(
          Effect.map(
            Day.use((days) => days.get(dayOf(sam, "2026-12-18"))),
            ({ meals }) => meals.length
          ),
          1
        );
        const { shows } = yield* page({});
        yield* shows(text("438"));
      })
    )
);
