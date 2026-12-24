import { TestDevice } from "@effect/ui-native/testing";
import { expect, it } from "@effect/vitest";
import { Outbox } from "@gloups/client/Outbox";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { Favorites } from "@gloups/domain/Kitchen/Favorites.aggregate";
import { atWallClock } from "@gloups/domain/rules/calendar";
import { MAX_FIGURE } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Order from "effect/Order";
import { TestHost } from "effect/ui/testing";

import { Unpin, UnpinLive } from "../../src/favorites/commands.ts";
import * as Meals from "../../src/meals/commands.ts";
import { MealEdit } from "../../src/meals/edits.ts";
import { LogKnown } from "../../src/meals/log-known.ts";
import { type Known, usuals } from "../../src/meals/usual.ts";
import { answers, eventually, monday, now, sam } from "../sync/journal.ts";
import { breaks } from "../weights/session.ts";
import { curry, rice } from "./foods.ts";
import { elsewhere, firstMeal, firstReading, onPhone, today } from "./phone.ts";

const known: Known = {
  favorite: null,
  items: [rice],
  source: "manual",
  spread: 0,
  title: "Rice",
};
const asked = { known, language: "en", online: true, person: sam } as const;

/** On whichever clock the test runs on. */
const noonOf19 = atWallClock(
  "2026-12-19",
  12 * 60,
  new Intl.DateTimeFormat().resolvedOptions().timeZone
);

const meals = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  Effect.provide(body, [Meals.layer, UnpinLive]);

const eaten = Effect.map(today, ({ meals: all }) =>
  Arr.map(all, ({ eatenAt, mealType, source, title }) => ({
    eatenAt,
    mealType,
    source,
    title,
  }))
);

it.effect("a meal typed in is logged now, and can be taken back", () =>
  onPhone(({ played }) =>
    Effect.gen(function* () {
      const said = yield* LogKnown.make(asked).effect;
      expect(said.message).toBe("Added to lunch, 240\u00A0cal");
      expect(played).toStrictEqual(["success"]);
      yield* eventually(eaten, [
        { eatenAt: now, mealType: "lunch", source: "manual", title: "Rice" },
      ]);

      yield* said.action?.run ?? Effect.void;
      yield* eventually(eaten, []);
    }).pipe(meals)
  )
);

it.effect("a meal of a past day is logged at noon of that day", () =>
  onPhone(() =>
    Effect.gen(function* () {
      yield* LogKnown.make({ ...asked, date: "2026-12-19" }).effect;
      const outbox = yield* Outbox;
      const { entries } = yield* outbox.current;

      expect(entries[0]?.draft.write).toMatchObject({
        day: dayOf(sam, "2026-12-19"),
        eatenAt: noonOf19,
        mealType: "lunch",
      });
    }).pipe(meals)
  )
);

it.effect("a moment the clock would not have said is explained once", () =>
  onPhone(() =>
    Effect.gen(function* () {
      const breakfast = LogKnown.make({
        ...asked,
        mealType: "breakfast",
      });
      const first = yield* breakfast.effect;
      const second = yield* breakfast.effect;

      expect([first.message, second.message]).toStrictEqual([
        "Added to breakfast, 240\u00A0cal. Filed by what it contains, not by the time: tap the meal’s moment to change it.",
        "Added to breakfast, 240\u00A0cal",
      ]);
    }).pipe(meals)
  )
);

it.effect("with no network, a meal is kept and says that it waits", () =>
  onPhone(({ network }) =>
    Effect.gen(function* () {
      network.up = false;
      const said = yield* LogKnown.make({ ...asked, online: false }).effect;
      expect(said).toStrictEqual({
        message: "Saved: it will go out as soon as you’re back online.",
      });
      yield* eaten.pipe(answers([]));

      network.up = true;
      const outbox = yield* Outbox;
      yield* outbox.retry;
      yield* eventually(Effect.map(eaten, Arr.length), 1);
    }).pipe(meals)
  )
);

it.effect("a favourite counts as used once it is logged", () =>
  onPhone(() =>
    Effect.gen(function* () {
      const kept = Effect.map(
        Favorites.use((favorites) => favorites.get(sam)),
        ({ favorites }) =>
          Arr.map(favorites, ({ sourceItemId, title, uses }) => ({
            sourceItemId,
            title,
            uses,
          }))
      );
      const pinned = { sourceItemId: "m1.0", title: "Basmati rice" };
      yield* Meals.Pin.make({ itemId: "m1.0", meal: curry(), person: sam })
        .effect;
      yield* eventually(kept, [{ ...pinned, uses: 0 }]);

      const { favorites } = yield* Favorites.use((all) => all.get(sam));
      const [usual] = usuals({ favorites, language: "en", meals: [] });
      yield* LogKnown.make({ ...asked, known: usual?.known ?? known }).effect;
      yield* eventually(kept, [{ ...pinned, uses: 1 }]);

      yield* Unpin.make({ favoriteId: usual?.id ?? "", person: sam }).effect;
      yield* eventually(kept, []);
    }).pipe(meals)
  )
);

it.effect("a deleted meal comes back as it was, without its photo", () =>
  onPhone(() =>
    Effect.gen(function* () {
      yield* elsewhere({ mealId: "m-1", spread: 0.2, title: "Rice bowl" });
      const meal = yield* firstMeal;

      const said = yield* Meals.DeleteMeal.make({
        day: monday,
        language: "en",
        meal,
      }).effect;
      yield* eventually(eaten, []);
      yield* said.action?.run ?? Effect.void;
      yield* eventually(Effect.map(eaten, Arr.length), 1);

      const { meals: after } = yield* today;
      const { id, items, ...same } = meal;
      expect(after[0]).toMatchObject(same);
      expect(after[0]?.id).not.toBe(id);
      expect(after[0]?.items).toHaveLength(items.length);
    }).pipe(meals)
  )
);

it.effect("a meal whose hour is on another day goes there", () =>
  onPhone(() =>
    Effect.gen(function* () {
      yield* elsewhere({ mealId: "m-1" });
      const meal = yield* firstMeal;

      const change = (edit: MealEdit) =>
        Meals.ChangeMeal.make({
          day: monday,
          edit,
          language: "en",
          meal,
          recent: [],
        }).effect;

      yield* change(MealEdit.Eaten({ at: now - 86_400_000 }));
      yield* eventually(eaten, []);
      yield* eventually(
        Effect.map(
          Day.use((days) => days.get(dayOf(sam, "2026-12-20"))),
          ({ meals: all }) => Arr.map(all, ({ id }) => id)
        ),
        ["m-1"]
      );
    }).pipe(meals)
  )
);

it.effect("a photo waits in the outbox, and is looked at meanwhile", () =>
  onPhone(({ files, model, network }) =>
    Effect.gen(function* () {
      network.up = false;
      files.set("file:///cache/plates/before.jpg", new Uint8Array([9]));
      files.set("file:///cache/small.jpg", new Uint8Array([1, 2]));
      const { mealId } = yield* Meals.AskMeal.make({
        evidence: {
          _tag: "Shot",
          depth: { distanceCm: 35, frameWidthCm: 42 },
          note: "no sauce",
          uri: "file:///cache/small.jpg",
        },
        language: "en",
        person: sam,
      }).effect;

      expect(Arr.sort(files.keys(), Order.String)).toStrictEqual([
        `file:///cache/plates/${mealId}.jpg`,
        `file:///documents/pending/${mealId}.jpg`,
      ]);

      network.up = true;
      const outbox = yield* Outbox;
      yield* outbox.retry;
      yield* eventually(
        Effect.sync(() => model.asked),
        ["photo: no sauce"]
      );
      // The server has it: only the one that is looked at stays.
      expect([...files.keys()]).toStrictEqual([
        `file:///cache/plates/${mealId}.jpg`,
      ]);
    }).pipe(meals)
  )
);

it.effect("a measure no table has is left out", () =>
  onPhone(({ files }) =>
    Effect.gen(function* () {
      files.set("file:///cache/small.jpg", new Uint8Array([1]));
      yield* Meals.AskMeal.make({
        evidence: {
          _tag: "Shot",
          depth: { distanceCm: 0, frameWidthCm: 42 },
          note: null,
          uri: "file:///cache/small.jpg",
        },
        language: "en",
        person: sam,
      }).effect;
      const outbox = yield* Outbox;
      const { entries } = yield* outbox.current;
      expect(entries[0]?.draft.write).toMatchObject({
        aim: { evidence: { depth: null } },
      });
    }).pipe(meals)
  )
);

it.effect("asked again, it is still one meal", () =>
  onPhone(({ model }) =>
    Effect.gen(function* () {
      const { mealId } = yield* Meals.AskMeal.make({
        evidence: { _tag: "Words", text: "curry" },
        language: "en",
        person: sam,
      }).effect;
      const failed = Effect.map(today, ({ reading }) =>
        Arr.map(reading, (one) => one.failed)
      );
      yield* model.fails("ai_overloaded");
      yield* eventually(failed, ["unavailable"]);

      const { aim, eatenAt } = yield* firstReading;
      const again = Meals.AskAgain.make({
        aim,
        day: monday,
        eatenAt,
        language: "en",
        mealId,
      });
      yield* again.effect;
      yield* model.ends({ foods: [rice] });
      yield* eventually(
        Effect.map(today, (day) => [
          Arr.map(day.meals, ({ id }) => id),
          day.reading.length,
        ]),
        [[mealId], 0]
      );
      expect(model.asked).toStrictEqual(["curry", "curry"]);
    }).pipe(meals)
  )
);

it.effect("what ended with nothing is let go of", () =>
  onPhone(({ model, network }) =>
    Effect.gen(function* () {
      const outbox = yield* Outbox;
      const ask = Meals.AskMeal.make({
        evidence: { _tag: "Words", text: "a chair" },
        language: "en",
        person: sam,
      });
      yield* ask.effect;
      yield* model.ends({ foods: [rice], notFood: true });
      const readings = Effect.map(today, ({ reading }) => reading.length);
      yield* eventually(
        Effect.map(today, ({ reading }) => reading[0]?.failed),
        "no_food"
      );
      const { id: readingId } = yield* firstReading;
      yield* Meals.LetGo.make({
        commandId: null,
        day: monday,
        readingId,
      }).effect;
      yield* eventually(readings, 0);

      network.up = false;
      yield* ask.effect;
      const waiting = Effect.map(outbox.current, ({ entries }) =>
        Arr.filter(entries, ({ committed }) => committed === null)
      );
      const [held] = yield* waiting;
      yield* Meals.LetGo.make({
        commandId: held?.commandId ?? null,
        day: monday,
        readingId: null,
      }).effect;
      yield* waiting.pipe(answers([]));
    }).pipe(meals)
  )
);

it.effect("a way back the phone cannot store is told", () =>
  onPhone(({ store }) =>
    Effect.gen(function* () {
      const logged = yield* LogKnown.make(asked).effect;
      const deleted = yield* Meals.DeleteMeal.make({
        day: monday,
        language: "en",
        meal: curry(),
      }).effect;
      breaks(store);
      yield* Effect.forkChild(logged.action?.run ?? Effect.void);
      yield* TestHost.settle;
      yield* Effect.forkChild(deleted.action?.run ?? Effect.void);
      yield* TestHost.settle;

      const device = yield* TestDevice.TestDevice;
      expect(device.log()).toMatchObject([
        { title: "The meal is still there, the undo didn’t go through." },
        { title: "The meal couldn’t come back." },
      ]);
    }).pipe(meals)
  )
);

it.effect(
  "a meal the journal does not take is not kept, and breaks nothing",
  () =>
    onPhone(() =>
      Effect.gen(function* () {
        const heavy = {
          ...rice,
          portion: { ...rice.portion, kcal: MAX_FIGURE + 1 },
        };
        const kept = yield* Effect.all(
          [
            LogKnown.make({
              ...asked,
              known: { ...known, items: [heavy] },
            }).effect,
            Meals.ChangeMeal.make({
              day: monday,
              edit: MealEdit.Added({ food: heavy }),
              language: "en",
              meal: curry(),
              recent: [],
            }).effect,
            Meals.Pin.make({
              itemId: null,
              meal: curry({ foods: [heavy] }),
              person: sam,
            }).effect,
          ],
          { concurrency: 1, mode: "result" }
        );

        expect(Arr.map(kept, ({ _tag }) => _tag)).toStrictEqual([
          "Failure",
          "Failure",
          "Failure",
        ]);
        const { entries } = yield* Outbox.use(({ current }) => current);
        expect(entries).toStrictEqual([]);
      }).pipe(meals)
    )
);
