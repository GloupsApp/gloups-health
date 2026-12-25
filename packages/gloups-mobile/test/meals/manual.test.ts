import { expect, it } from "@effect/vitest";
import { settled } from "@gloups/domain/testing/turns";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import { Locator } from "effect/ui/testing";

import { AskMeal, layer as Meals } from "../../src/meals/commands.ts";
import { ManualPage } from "../../src/pages/manual.ts";
import { labelled } from "../kit/bench.ts";
import { eventually, sam } from "../sync/journal.ts";
import { elsewhere, first, onPhone, open, today } from "./phone.ts";

it.effect("a meal typed in is logged, and its page leaves a toast", () =>
  onPhone(({ visited }) =>
    Effect.gen(function* () {
      const { play, press, props, shows } = yield* open((h) =>
        ManualPage(h, { props: { q: "Feta salad" } })
      );
      // What was written elsewhere names the first food.
      expect(props(labelled("Food"))).toMatchObject({ value: "Feta salad" });
      yield* play.fire(labelled("Quantity"), "input", { value: "150" });
      yield* play.fire(labelled("Calories"), "input", { value: "264,4" });
      yield* play.fire(labelled("Fat in grams"), "input", { value: "21,3" });
      yield* press("Add");

      yield* play.expect(labelled("Food")).toBeAbsent();
      yield* play
        .expect(Locator.text("Swipe a line left to remove it."))
        .toExist();
      yield* press("Add to journal");
      yield* shows(Locator.text("Added to lunch, 264\u00A0cal"));
      expect(visited).toStrictEqual(["back"]);
      yield* eventually(
        Effect.map(today, ({ meals }) =>
          Arr.map(meals, ({ items: [item], title }) => [
            title,
            item?.portion.fatG,
            item?.portion.grams,
          ])
        ),
        [["Feta salad", 21.3, 150]]
      );
    })
  )
);

it.effect("a meal in place of one not read ends its reading once saved", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      const reading = Effect.map(today, (day) => day.reading.length);
      const { mealId } = yield* AskMeal.make({
        evidence: { _tag: "Words", text: "Feta salad" },
        language: "en",
        person: sam,
      }).effect.pipe(Effect.provide(Meals));
      yield* model.fails("ai_used_up");
      yield* eventually(
        Effect.map(today, (day) => day.reading[0]?.failed),
        "used_up"
      );
      const { play, press, shows } = yield* open((h) =>
        ManualPage(h, { props: { meal: mealId, q: "Feta salad" } })
      );
      yield* play.fire(labelled("Calories"), "input", { value: "264" });
      yield* press("Add");
      yield* settled;
      yield* eventually(reading, 1);

      yield* press("Add to journal");
      yield* shows(Locator.text(/^Added to lunch, /u));
      yield* eventually(reading, 0);
      yield* eventually(
        Effect.map(today, ({ meals }) => Arr.map(meals, ({ id }) => id)),
        [mealId]
      );
    })
  )
);

it.effect("the words brought there come before the usual foods", () =>
  onPhone(() =>
    Effect.gen(function* () {
      yield* elsewhere({ mealId: "m-1" });
      const { play, shows } = yield* open((h) =>
        ManualPage(h, { props: { q: "Feta salad" } })
      );
      yield* shows(labelled("Add Rice"));
      const labels = Arr.map(
        Locator.elements(play.root.container),
        ({ props }) => props?.["accessibilityLabel"]
      );
      expect(labels.indexOf("Food")).toBeLessThan(labels.indexOf("Add Rice"));
    })
  )
);

it.effect("a food comes from what was eaten, and goes back once undone", () =>
  onPhone(() =>
    Effect.gen(function* () {
      yield* elsewhere({ mealId: "m-1" });
      const { play, press, shows } = yield* open((h) =>
        ManualPage(h, { props: {} })
      );
      yield* shows(labelled("Add Rice"));
      yield* press("Add Rice");
      yield* press("Add a food");
      yield* shows(labelled("Add Rice"));
      yield* press("Add Rice");

      const lines = labelled("Rice, 100 g, 130\u00A0cal");
      yield* play.expect(lines).toHaveCount(2);
      yield* play.expect(Locator.text("260")).toExist();
      yield* play.fire(first(lines), "accessibilityAction", {
        actionName: "delete",
      });
      yield* play.expect(lines).toHaveCount(1);
      yield* press("Undo, put back Rice");
      yield* play.expect(lines).toHaveCount(2);
    })
  )
);

it.effect("nothing is logged while there is no food", () =>
  onPhone(({ visited }) =>
    Effect.gen(function* () {
      const { play, props } = yield* open((h) => ManualPage(h, { props: {} }));
      const close = labelled("Close");
      // Of the food first, then of the page.
      yield* play.expect(close).toHaveCount(2);
      yield* play.fire(
        Locator.make("the last", (root) =>
          Arr.takeRight(Locator.all(root, close), 1)
        ),
        "press",
        { x: 0, y: 0 }
      );
      expect(props(labelled("Add to journal"))).toMatchObject({
        accessibilityState: { disabled: true },
      });
      yield* play.fire(close, "press", { x: 0, y: 0 });
      expect(visited).toStrictEqual(["back"]);
    })
  )
);

it.effect("a phone that cannot store the meal says so, and keeps it", () =>
  onPhone(({ played, store }) =>
    Effect.gen(function* () {
      yield* elsewhere({ mealId: "m-1" });
      const { play, press, shows } = yield* open((h) =>
        ManualPage(h, { props: {} })
      );
      yield* shows(labelled("Add Rice"));
      yield* press("Add Rice");
      const { set } = store;
      Reflect.set(store, "set", () =>
        Effect.fail(
          new KeyValueStore.KeyValueStoreError({
            message: "full",
            method: "set",
          })
        )
      );
      yield* press("Add to journal");
      yield* shows(
        Locator.text("The meal didn’t go through. Try again in a moment.")
      );
      expect(played).toStrictEqual(["error"]);

      Reflect.set(store, "set", set);
      yield* press("Add to journal");
      yield* shows(Locator.text("Added to lunch, 130\u00A0cal"));
      yield* play.expect(Locator.text(/didn’t go through/u)).toBeAbsent();
    })
  )
);

it.effect("a figure the journal does not take adds nothing", () =>
  onPhone(() =>
    Effect.gen(function* () {
      const { play, press, props, shows } = yield* open((h) =>
        ManualPage(h, { props: { q: "Feta salad" } })
      );
      const isOff = () =>
        props(labelled("Add"))["accessibilityState"] as object;
      for (const field of ["Calories", "Fat in grams"]) {
        yield* play.fire(labelled("Calories"), "input", { value: "264" });
        yield* play.fire(labelled(field), "input", { value: "100001" });
        expect(isOff()).toMatchObject({ disabled: true });
        yield* play.fire(labelled(field), "input", { value: "100000" });
        expect(isOff()).toMatchObject({ disabled: false });
      }

      yield* press("Add");
      yield* press("Add to journal");
      yield* shows(Locator.text(/^Added to lunch, /u));
    })
  )
);
