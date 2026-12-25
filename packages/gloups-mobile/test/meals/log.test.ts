import { TestDevice } from "@effect/ui-native/testing";
import { expect, it } from "@effect/vitest";
import { Outbox } from "@gloups/client/Outbox";
import { settled } from "@gloups/domain/testing/turns";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as TestClock from "effect/testing/TestClock";
import { Locator } from "effect/ui/testing";

import { AskMeal, layer as Meals } from "../../src/meals/commands.ts";
import { LogPage } from "../../src/pages/log.ts";
import { ManualPage } from "../../src/pages/manual.ts";
import { AppRoute } from "../../src/routes.ts";
import { labelled, withProp } from "../kit/bench.ts";
import { date, eventually, profiled, sam } from "../sync/journal.ts";
import { chicken, rice } from "./foods.ts";
import {
  elsewhere,
  firstMeal,
  firstReading,
  type Model,
  type OnPhone,
  onPhone,
  open,
  today,
} from "./phone.ts";

const text = Locator.text;
const touch = { x: 0, y: 0 };
const busy = Locator.tag("activityIndicator");
const field = labelled("What you ate");
const page = (search: Parameters<typeof LogPage>[1]["props"] = {}) =>
  open((h) => LogPage(h, { props: search }));

/** A sentence written and sent. */
const described = (words: string, search?: Parameters<typeof page>[0]) =>
  Effect.gen(function* () {
    const drawn = yield* page(search);
    yield* drawn.play.fire(field, "input", { value: words });
    yield* drawn.press("Analyze");

    return drawn;
  });

/** A plate photographed, as the camera sends it. */
const photographed = AskMeal.make({
  evidence: {
    _tag: "Shot",
    depth: null,
    note: null,
    uri: "file:///cache/small.jpg",
  },
  language: "en",
  person: sam,
}).effect.pipe(Effect.provide(Meals));

const waits = Outbox.use(({ current }) =>
  Effect.map(current, ({ entries }) =>
    Arr.countBy(entries, ({ committed }) => committed === null)
  )
);

/** The three analyses of the day, spent. */
const spent = Effect.fnUntraced(function* (model: Model) {
  for (const words of ["one", "two", "three"]) {
    yield* Effect.scoped(
      Effect.gen(function* () {
        const { shows } = yield* described(words);
        yield* shows(text(`“${words}”`));
        yield* model.ends({ foods: [rice], title: words });
        yield* shows(text(words));
      })
    );
  }
});

const NONE_LEFT = "You’ve used your 3 analyses for today";

const mealIds = Effect.map(today, ({ meals }) =>
  Arr.map(meals, ({ id }) => id)
);

it.effect("a sentence is read, and becomes a meal that can be put right", () =>
  onPhone(({ model, visited }) =>
    Effect.gen(function* () {
      yield* profiled();
      model.tips = [
        {
          kind: "resize",
          line: 1,
          name: "",
          quantity: 90,
          text: "Half the rice",
        },
        { kind: "remove", line: 1, name: "", quantity: 0, text: "No rice" },
      ];
      const { play, press, shows } = yield* described("chicken curry");
      yield* shows(text("“chicken curry”"));
      yield* play.expect(labelled("Analysis in progress")).toExist();

      yield* model.ends({ foods: [rice, chicken], title: "Chicken curry" });
      yield* shows(text("Chicken curry"));
      yield* play.expect(text("438")).toExist();
      yield* play.expect(text("You have 1,968\u00A0cal left today")).toExist();

      // The tip is a choice: taken, the others on that food go with it.
      yield* shows(labelled("Half the rice"));
      yield* press("Half the rice");
      yield* shows(text("318"));
      yield* play.expect(labelled("No rice")).toBeAbsent();

      yield* press("Show the details of Grilled chicken");
      yield* press("Remove Grilled chicken from the meal");
      yield* shows(text("120"));
      yield* press("Undo, put back Grilled chicken");
      yield* shows(text("318"));

      yield* press("Done");
      expect(visited).toStrictEqual(["back"]);
      yield* eventually(
        Effect.map(firstMeal, ({ items }) =>
          Arr.map(items, ({ name, portion }) => [name, portion.quantity])
        ),
        [
          ["Basmati rice", 90],
          ["Grilled chicken", 120],
        ]
      );
    })
  )
);

it.effect("a sentence that came with a link waits to be sent", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      const { play, press, props, shows } = yield* page({ q: "soup" });
      yield* TestClock.adjust("1 minute");
      expect(props(field)).toMatchObject({ value: "soup" });
      yield* play.expect(busy).toBeAbsent();
      yield* waits.pipe(Effect.map((count) => expect(count).toBe(0)));
      expect(model.asked).toStrictEqual([]);

      yield* press("Analyze");
      yield* shows(text("“soup”"));
      yield* model.ends({ foods: [rice], title: "Soup" });
      yield* shows(text("Soup"));
      expect(model.asked).toStrictEqual(["soup"]);
    })
  )
);

it.effect("makes room for the keyboard once, under the meal it read", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      const { play, shows } = yield* described("soup");
      yield* shows(text("“soup”"));
      yield* model.ends({ foods: [rice], title: "Soup" });
      yield* shows(text("Soup"));
      // The sheet ends above the keyboard, so what scrolls in it must not make room too.
      yield* play
        .expect(withProp("automaticallyAdjustKeyboardInsets")(true))
        .toBeAbsent();
    })
  )
);

it.effect("a past day is written to, and says nothing of today", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      const { play, shows } = yield* described("soup", {
        date: "2026-12-19",
      });
      yield* shows(text("“soup”"));
      yield* model.ends({ foods: [rice], title: "Soup" });
      yield* shows(text("Soup"));
      yield* play.expect(text(/left today/u)).toBeAbsent();
      yield* mealIds.pipe(Effect.map((ids) => expect(ids).toStrictEqual([])));
    })
  )
);

it.effect("leaving and coming back shows the same analysis", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      yield* Effect.scoped(
        Effect.gen(function* () {
          const { press, shows } = yield* described("chicken curry");
          yield* shows(text("“chicken curry”"));
          yield* press("Keep going in the background");
        })
      );
      const { mealId } = yield* eventually(
        Effect.map(today, ({ reading }) => reading.length),
        1
      ).pipe(Effect.andThen(firstReading));

      const { shows } = yield* page({ meal: mealId });
      yield* shows(text("“chicken curry”"));
      yield* model.ends({ foods: [rice], title: "Chicken curry" });
      yield* shows(text("Chicken curry"));
      expect(model.asked).toStrictEqual(["chicken curry"]);
    })
  )
);

it.effect("a plate is read on its photo, food by food", () =>
  onPhone(({ files, model }) =>
    Effect.gen(function* () {
      files.set("file:///cache/small.jpg", new Uint8Array([1]));
      const { mealId } = yield* photographed;
      const { play, shows } = yield* page({ meal: mealId });
      const picture = Locator.tag("image");
      yield* shows(text("Looking at your plate"));
      expect(play.root.get(picture).props?.["source"]).toStrictEqual({
        uri: `file:///cache/plates/${mealId}.jpg`,
      });

      yield* model.sees(rice);
      yield* shows(text("Basmati rice · 240\u00A0cal"));
      yield* model.sees(chicken);
      yield* shows(text("Grilled chicken · 198\u00A0cal"));
      yield* play.expect(text("438")).toExist();
      yield* play.expect(text("cal and counting")).toExist();
      yield* play.expect(text("Running total")).toBeAbsent();

      yield* model.ends({ foods: [rice, chicken], title: "Chicken curry" });
      yield* shows(text("Chicken curry"));
    })
  )
);

it.effect("a plate nobody can read is taken again, and leaves the day", () =>
  onPhone(({ files, model, visited }) =>
    Effect.gen(function* () {
      files.set("file:///cache/small.jpg", new Uint8Array([1]));
      const { mealId } = yield* photographed;
      const { press, shows } = yield* page({ meal: mealId });
      yield* model.fails("ai_unreadable");
      yield* shows(text("I can’t read this plate"));
      yield* press("Retake the photo");
      expect(visited).toStrictEqual([
        { instead: AppRoute.Camera({ search: { date: undefined } }) },
      ]);
      yield* eventually(
        Effect.map(today, ({ reading }) => reading.length),
        0
      );
    })
  )
);

it.effect("a model that fails is asked again for the same meal", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      const { play, press, shows } = yield* described("chicken curry");
      yield* shows(text("“chicken curry”"));
      yield* model.fails("ai_overloaded");
      yield* shows(text("Gloups is swamped"));
      const device = yield* TestDevice.TestDevice;
      expect(device.log()).toContainEqual({
        _tag: "Announce",
        announcement: "Gloups is swamped",
      });
      const { mealId } = yield* firstReading;

      yield* press("Try again");
      yield* shows(text("“chicken curry”"));
      yield* model.ends({ foods: [rice], title: "Chicken curry" });
      yield* shows(text("Chicken curry"));
      yield* play.expect(text("Gloups is swamped")).toBeAbsent();
      yield* eventually(mealIds, [mealId]);
      expect(model.asked).toStrictEqual(["chicken curry", "chicken curry"]);
    })
  )
);

it.effect(
  "with no free AI left today, it is logged by hand or asked again",
  () =>
    onPhone(({ model, visited }) =>
      Effect.gen(function* () {
        const { press, shows } = yield* described("chicken curry");
        yield* model.fails("ai_used_up");
        yield* shows(text("The free AI was used up"));
        yield* press("Try again");
        yield* shows(text("“chicken curry”"));
        yield* model.fails("ai_used_up");
        yield* shows(text("The free AI was used up"));
        yield* press("Log by hand");
        // What was written is looked for by hand, and stays until it is saved.
        const { mealId } = yield* firstReading;
        expect(visited).toStrictEqual([
          {
            instead: AppRoute.Manual({
              search: { date: undefined, meal: mealId, q: "chicken curry" },
            }),
          },
        ]);
        yield* settled;
        yield* Effect.map(today, ({ reading }) =>
          expect(reading).toHaveLength(1)
        );
      })
    )
);

it.effect("closed with no free AI left, it waits in the journal", () =>
  onPhone(({ model, visited }) =>
    Effect.gen(function* () {
      const reading = Effect.map(today, (day) => day.reading.length);
      const { press, shows } = yield* described("chicken curry");
      yield* model.fails("ai_used_up");
      yield* shows(text(/^It’s back every day at 1:00\u00A0AM\./u));
      yield* press("Close");
      expect(visited).toStrictEqual(["back"]);
      yield* settled;
      yield* eventually(reading, 1);

      yield* press("Don’t keep this meal");
      expect(visited).toStrictEqual(["back", "back"]);
      yield* eventually(reading, 0);
    })
  )
);

it.effect("nothing to eat: the sentence comes back, and the reading goes", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      const { play, press, props, shows } = yield* described("a chair");
      yield* model.ends({ foods: [rice], notFood: true });
      yield* shows(text("I don’t see anything to eat"));
      yield* press("Start over");
      yield* play.expect(field).toExist();
      expect(props(field)).toMatchObject({ value: "a chair" });
      yield* eventually(
        Effect.map(today, ({ meals, reading }) => [
          meals.length,
          reading.length,
        ]),
        [0, 0]
      );
    })
  )
);

it.effect("with no network it is saved, and read once there is one", () =>
  onPhone(({ model, network }) =>
    Effect.gen(function* () {
      network.up = false;
      yield* Effect.scoped(
        Effect.gen(function* () {
          const { shows } = yield* described("chicken curry");
          yield* shows(text("Saved for later"));
        })
      );
      expect(model.asked).toStrictEqual([]);

      network.up = true;
      const outbox = yield* Outbox;
      yield* outbox.retry;
      yield* eventually(
        Effect.sync(() => model.asked),
        ["chicken curry"]
      );
      const { mealId } = yield* firstReading;
      yield* model.ends({ foods: [rice], title: "Chicken curry" });
      yield* eventually(mealIds, [mealId]);
    })
  )
);

it.effect("a plate photographed with no network lands once there is one", () =>
  onPhone(({ files, model, network }) =>
    Effect.gen(function* () {
      files.set("file:///cache/small.jpg", new Uint8Array([1]));
      network.up = false;
      const { mealId } = yield* photographed;
      yield* mealIds.pipe(Effect.map((ids) => expect(ids).toStrictEqual([])));

      network.up = true;
      yield* Outbox.use(({ retry }) => retry);
      yield* model.ends({ foods: [rice, chicken], title: "Chicken curry" });
      yield* eventually(mealIds, [mealId]);
      expect(model.asked).toStrictEqual(["photo: "]);
    })
  )
);

it.effect("the last analysis spent, the question is given up", () =>
  onPhone(({ model, visited }) =>
    Effect.gen(function* () {
      yield* spent(model);
      const { press, shows } = yield* described("four");
      yield* shows(text(/^They come back tomorrow morning/u));
      yield* press("Log by hand");
      expect(visited).toStrictEqual([
        {
          instead: AppRoute.Manual({ search: { date: undefined, q: "four" } }),
        },
      ]);
      expect(model.asked).toStrictEqual(["one", "two", "three"]);
      yield* eventually(waits, 0);
    })
  )
);

/** A plate photographed with no network, once the day's analyses are spent. */
const heldPlate = Effect.fnUntraced(function* ({
  files,
  model,
  network,
}: OnPhone) {
  yield* spent(model);
  files.set("file:///cache/small.jpg", new Uint8Array([1]));
  network.up = false;
  const { mealId } = yield* photographed;
  network.up = true;
  yield* Outbox.use(({ retry }) => retry);

  return mealId;
});

it.effect("a plate that waits for tomorrow is looked at, and still lands", () =>
  onPhone((on) =>
    Effect.gen(function* () {
      const { model } = on;
      const mealId = yield* heldPlate(on);
      const { shows } = yield* page({ meal: mealId });
      yield* shows(text(NONE_LEFT));
      yield* shows(text(/^This meal is kept/u));
      yield* waits.pipe(Effect.map((count) => expect(count).toBe(1)));

      // To the minute: a model that says nothing for hours is given up.
      const { entries } = yield* Outbox.use(({ current }) => current);
      const { waitsUntil } = Option.getOrThrow(Arr.last(entries));
      yield* TestClock.setTime(waitsUntil ?? 0);
      yield* shows(text("Looking at your plate"));
      yield* model.ends({ foods: [rice, chicken], title: "Chicken curry" });
      yield* shows(text("Chicken curry"));
      expect(model.asked).toStrictEqual(["one", "two", "three", "photo: "]);
      yield* eventually(
        Effect.map(mealIds, (ids) => Arr.contains(ids, mealId)),
        true
      );
    })
  )
);

it.effect("tomorrow, with no network, that plate still waits", () =>
  onPhone((on) =>
    Effect.gen(function* () {
      const mealId = yield* heldPlate(on);
      on.network.up = false;
      yield* TestClock.adjust("20 hours");
      const { play, shows } = yield* page({ date, meal: mealId });
      yield* shows(text("Saved for later"));
      yield* play.expect(text(NONE_LEFT)).toBeAbsent();
      yield* waits.pipe(Effect.map((count) => expect(count).toBe(1)));
    })
  )
);

it.effect("a plate that waits goes once its meal is saved by hand", () =>
  onPhone((on) =>
    Effect.gen(function* () {
      const mealId = yield* heldPlate(on);
      yield* Effect.scoped(
        Effect.gen(function* () {
          const { press, shows } = yield* page({ meal: mealId });
          yield* shows(text(NONE_LEFT));
          yield* press("Log by hand");
        })
      );
      yield* settled;
      yield* Effect.map(waits, (count) => expect(count).toBe(1));

      yield* elsewhere({ mealId: "m-1" });
      const { press, shows } = yield* open((h) =>
        ManualPage(h, { props: { meal: mealId } })
      );
      yield* shows(labelled("Add Rice"));
      yield* press("Add Rice");
      yield* press("Add to journal");
      yield* eventually(waits, 0);
      yield* eventually(
        Effect.map(mealIds, (ids) => Arr.contains(ids, mealId)),
        true
      );
      expect(on.model.asked).toStrictEqual(["one", "two", "three"]);
    })
  )
);

it.effect("a sheet left open past midnight follows its question", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      const { play, press, shows } = yield* page();
      yield* shows(field);
      yield* TestClock.adjust("20 hours");
      yield* play.fire(field, "input", { value: "porridge" });
      yield* press("Analyze");
      yield* shows(text("“porridge”"));
      yield* model.ends({ foods: [rice], title: "Porridge" });
      yield* shows(text("Porridge"));
    })
  )
);

it.effect("a plate the server broke on is asked again with its photo", () =>
  onPhone(({ files, model, network }) =>
    Effect.gen(function* () {
      files.set("file:///cache/small.jpg", new Uint8Array([1]));
      network.breaks = true;
      const { mealId } = yield* photographed;
      yield* TestClock.adjust("14 hours");
      yield* eventually(
        Outbox.use(({ current }) =>
          Effect.map(current, ({ dropped }) =>
            Arr.map(dropped, ({ reason }) => reason)
          )
        ),
        ["Broken"]
      );

      network.breaks = false;
      const { play, press, shows } = yield* page({ date, meal: mealId });
      yield* shows(text("That didn’t work"));
      yield* play.expect(labelled("Retake the photo")).toBeAbsent();
      yield* press("Try again");
      yield* shows(text("Looking at your plate"));
      yield* model.ends({ foods: [rice], title: "Rice" });
      yield* shows(text("Rice"));
      yield* eventually(mealIds, [mealId]);
    })
  )
);

it.effect("a correction rewrites the meal, and one that fails leaves it", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      const { play, press, props, shows } = yield* described("chicken curry");
      yield* model.ends({ foods: [rice, chicken], title: "Chicken curry" });
      yield* shows(text("438"));
      const correct = play.fire(text("Correct in a sentence"), "press", touch);

      yield* correct;
      yield* play.expect(labelled("Done")).toBeAbsent();
      yield* press("No sauce");
      yield* shows(text("“no sauce”"));
      yield* model.fails("ai_unreadable");
      yield* shows(text("The last change didn’t go through, nothing changed."));
      yield* play.expect(text("438")).toExist();
      yield* eventually(
        Effect.map(today, ({ reading }) => reading.length),
        0
      );

      yield* correct;
      yield* press("No sauce");
      yield* model.fails("ai_used_up");
      yield* shows(text(/^The free AI was used up\./u));
      yield* play.expect(text("438")).toExist();

      // The sentence that was not read is there, to change or to send again.
      yield* correct;
      expect(props(labelled("Your correction"))).toMatchObject({
        value: "no sauce",
      });
      yield* play.fire(labelled("Your correction"), "input", {
        value: " only rice ",
      });
      yield* press("Recalculate");
      yield* model.ends({ foods: [rice], title: "Rice" });
      yield* shows(text("240"));
      yield* play.expect(text(/didn’t go through/u)).toBeAbsent();
      expect(model.asked).toStrictEqual([
        "chicken curry",
        "correct: no sauce",
        "correct: no sauce",
        "correct: only rice",
      ]);
    })
  )
);

it.effect("a food described is added once it is read", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      const { play, press, props, shows } = yield* described("rice");
      yield* model.ends({ foods: [rice], title: "Rice" });
      yield* shows(text("240"));
      yield* press("Add a food");
      yield* play.fire(labelled("feta, bread, yogurt"), "input", {
        value: "chicken",
      });
      yield* TestClock.adjust("200 millis");
      yield* play.fire(text("Ask about “chicken”"), "press", touch);
      yield* shows(busy);
      expect(props(labelled("Add a food"))).toMatchObject({
        accessibilityState: { busy: true },
      });
      yield* model.ends({ foods: [chicken] });
      yield* shows(text("438"));
      yield* play.expect(busy).toBeAbsent();
    })
  )
);

it.effect("a usual meal is one press away", () =>
  onPhone(({ visited }) =>
    Effect.gen(function* () {
      yield* elsewhere({ mealId: "m-1", title: "Porridge" });
      yield* elsewhere({ mealId: "m-2", title: "Porridge" });
      const { press, shows } = yield* page();
      yield* shows(labelled("Log Porridge again"));
      yield* press("Log Porridge again");
      yield* shows(text("Added to lunch, 130\u00A0cal"));
      expect(visited).toStrictEqual(["back"]);
      yield* eventually(Effect.map(mealIds, Arr.length), 3);
    })
  )
);
