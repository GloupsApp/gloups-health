import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { Favorites } from "@gloups/domain/Kitchen/Favorites.aggregate";
import { PinFavorite } from "@gloups/domain/Kitchen/PinFavorite.command";
import type { Favorite } from "@gloups/domain/rules/favorite";
import { totalsOf } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Order from "effect/Order";
import * as TestClock from "effect/testing/TestClock";
import { Locator, TestHost } from "effect/ui/testing";

import type { Look } from "../../src/kit/theme.ts";
import { FavoritesPage } from "../../src/pages/settings/favorites.ts";
import { labelled } from "../kit/bench.ts";
import { eventually, makePhone, monday, rice, sam } from "../sync/journal.ts";
import { plain } from "../weights/reports.ts";
import { breaks, onPage, phone } from "../weights/session.ts";

const page = (h: Look<never>) => FavoritesPage(h, {});

const { hidden, name, portion } = rice;
const serving = { hidden, name, portion };
const bowl: Favorite = {
  id: "f-bowl",
  items: [
    serving,
    {
      ...serving,
      name: "Egg",
      portion: { ...portion, kcal: 90, unit: "pièce", quantity: 1, grams: 60 },
    },
    {
      ...serving,
      hidden: true,
      name: "Oil",
      portion: { ...portion, kcal: 40 },
    },
  ],
  kind: "meal",
  sourceItemId: null,
  sourceMealId: "m-1",
  title: "Rice bowl",
};
const food: Favorite = {
  ...bowl,
  id: "f-rice",
  items: [serving],
  kind: "food",
  title: "Rice",
};

const pinned = Effect.gen(function* () {
  const favorites = yield* Favorites;
  yield* Effect.forEach(
    [food, bowl],
    (favorite) => favorites.send(PinFavorite.make({ favorite, person: sam })),
    { concurrency: 1, discard: true }
  );
}).pipe(Effect.provideService(CurrentPerson, { personId: sam }));

/** What the journal holds: each favourite by its name, and how often it was used. */
const list = Effect.flatMap(Favorites, (favorites) =>
  Effect.map(favorites.get(sam), (state) =>
    Arr.sort(
      Arr.map(state.favorites, ({ title, uses }) => `${title} ${uses}`),
      Order.String
    )
  )
);

/** The meals of today, with their moment and calories. */
const eaten = Effect.flatMap(Day, (days) =>
  Effect.map(days.get(monday), ({ meals }) =>
    Arr.map(
      meals,
      (meal) => `${meal.title} ${meal.mealType} ${totalsOf(meal).totalKcal}`
    )
  )
);

/** Of several, such as a field in each food, the one on top. */
const first = (locator: Locator.Locator) =>
  Locator.make(`the first ${locator.description}`, (root) =>
    Arr.take(Locator.all(root, locator), 1)
  );

const answer = (button: string) =>
  Effect.gen(function* () {
    const device = yield* TestDevice.TestDevice;
    device.answerAlert(button);
    yield* TestHost.settle;
  });

layer(phone, { buildPerTest: true })("the favourites", (it) => {
  it.effect("lists the meals, then the foods, and opens one in place", () =>
    onPage(page, { seed: pinned }, ({ play, shows, tap }) =>
      Effect.gen(function* () {
        yield* shows(Locator.text("Meals"));
        const closed = plain(play.root.text());
        yield* tap("Rice bowl, 260 calories. Show details");
        const open = plain(play.root.text());

        expect(closed).toMatch(/Meals.*Rice bowl260 cal · 3 foodsLog/u);
        expect(closed).toMatch(/Foods.*Rice130 cal · 100 gLog/u);
        expect(open).toContain("Egg90 cal");
        // The fat of the cooking counts, and has no name.
        expect(open).not.toContain("Oil");
        expect(open).toContain("Carbs 84 g");
        yield* play
          .expect(labelled("Rice bowl, 260 calories. Hide details"))
          .toExist();
      })
    )
  );

  it.effect("tells someone with none where they come from", () =>
    onPage(page, {}, ({ shows }) => shows(Locator.text("No favorites yet")))
  );

  it.effect("says that it waits when one is logged with no network", () =>
    Effect.gen(function* () {
      const on = yield* makePhone;
      yield* onPage(page, { on, seed: pinned }, ({ shows }) =>
        Effect.gen(function* () {
          yield* shows(labelled("Log Rice bowl today"));
          // Long enough for what was read to be kept.
          yield* TestClock.adjust("3 seconds");
        })
      );
      on.network.up = false;
      yield* onPage(page, { on }, ({ shows, tap }) =>
        Effect.gen(function* () {
          yield* tap("Log Rice bowl today");
          yield* shows(
            Locator.text("Saved: it will go out as soon as you’re back online.")
          );
        })
      );
    })
  );

  it.effect("logs one now, on the day and once, and leaves", () =>
    onPage(page, { seed: pinned }, ({ play, shows, tap, visited }) =>
      Effect.gen(function* () {
        const log = labelled("Log Rice bowl today");
        yield* shows(log);
        const button = play.root.get(log);
        // The second press comes before the list has answered the first.
        button.fire("press", { x: 0, y: 0 });
        button.fire("press", { x: 0, y: 0 });
        yield* shows(Locator.text(/^Added to lunch, 260/u));
        expect(visited()).toStrictEqual(["back"]);
        yield* eventually(eaten, ["Rice bowl lunch 260"]);
        yield* eventually(list, ["Rice 0", "Rice bowl 1"]);

        yield* tap("Undo");
        yield* eventually(eaten, []);
      })
    )
  );

  it.effect("says when it could not be taken back", () =>
    onPage(page, { seed: pinned }, ({ held, shows, tap }) =>
      Effect.gen(function* () {
        yield* shows(labelled("Log Rice today"));
        yield* tap("Log Rice today");
        yield* shows(Locator.text(/^Added to lunch, /u));
        breaks(held.store);
        yield* tap("Undo");
        const device = yield* TestDevice.TestDevice;
        expect(Arr.takeRight(device.log(), 1)).toMatchObject([
          {
            _tag: "Alert",
            title: "The meal is still there, the undo didn’t go through.",
          },
        ]);
      })
    )
  );

  it.effect("says so when it could not be logged, and stays", () =>
    onPage(page, { seed: pinned }, ({ held, shows, tap, visited }) =>
      Effect.gen(function* () {
        const device = yield* TestDevice.TestDevice;
        yield* shows(labelled("Log Rice today"));
        breaks(held.store);
        yield* tap("Log Rice today");
        expect(Arr.takeRight(device.log(), 1)).toMatchObject([
          {
            message: "Rice couldn’t be logged. Try again in a moment.",
            title: "Not logged",
          },
        ]);
        expect(visited()).toStrictEqual([]);
        yield* answer("OK");
      })
    )
  );

  it.effect("takes one off once the person confirms", () =>
    onPage(page, { seed: pinned }, ({ hides, play, shows, tap }) =>
      Effect.gen(function* () {
        const row = labelled("Rice, 130 calories. Show details");
        yield* shows(row);
        yield* play.fire(row, "accessibilityAction", { actionName: "remove" });
        yield* answer("Cancel");
        yield* play.expect(row).toExist();
        yield* tap("Remove Rice from favorites");
        yield* answer("Remove");
        yield* hides(row);
        yield* eventually(list, ["Rice bowl 0"]);
      })
    )
  );

  it.effect("gives it another name, other portions and fewer foods", () =>
    onPage(page, { seed: pinned }, ({ hides, play, props, shows, tap, type }) =>
      Effect.gen(function* () {
        const row = labelled("Rice bowl, 260 calories. Show details");
        yield* shows(row);
        yield* play.fire(row, "accessibilityAction", { actionName: "edit" });
        const title = labelled("Favorite name");
        yield* type(title, "  ");
        expect(props(labelled("Save"))).toMatchObject({
          accessibilityState: { disabled: true },
        });
        yield* type(title, " Big bowl ");
        yield* tap("Remove Oil from the favorite");
        // Twice the rice brings twice its calories.
        yield* play.fire(first(labelled("Quantity")), "endEditing", {
          value: "200",
        });
        yield* shows(Locator.text(/^350/u));
        yield* tap("Save");
        yield* hides(title);
        yield* shows(labelled("Big bowl, 350 calories. Show details"));
        yield* eventually(list, ["Big bowl 0", "Rice 0"]);
      })
    )
  );

  it.effect("says the same portion in another unit", () =>
    onPage(page, { seed: pinned }, ({ play, shows, tap }) =>
      Effect.gen(function* () {
        const row = labelled("Rice, 130 calories. Show details");
        yield* shows(row);
        yield* play.fire(row, "accessibilityAction", { actionName: "edit" });
        yield* tap("Change unit");
        yield* play.fire(Locator.text("bowl"), "press", { x: 0, y: 0 });
        yield* shows(Locator.text("1 bowl"));
        yield* play.expect(Locator.text(/^130.calories in all/u)).toExist();
        yield* tap("More");
        yield* shows(Locator.text("2 bowls"));
        yield* play.expect(Locator.text(/^260.calories in all/u)).toExist();
        yield* play.expect(Locator.text("Remove this line")).toBeAbsent();
      })
    )
  );

  it.effect("says when the list cannot be read, and tries again", () =>
    Effect.gen(function* () {
      const on = yield* makePhone;
      on.network.up = false;
      yield* onPage(page, { on, seed: pinned }, ({ shows, tap }) =>
        Effect.gen(function* () {
          yield* shows(Locator.text("The list couldn’t load."));
          on.network.up = true;
          yield* tap("Try again");
          yield* shows(labelled("Log Rice today"));
        })
      );
    })
  );
});
