import { expect, layer as suite } from "@effect/vitest";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { PlanMeal } from "@gloups/domain/Day/PlanMeal.command";
import { ShoppingList } from "@gloups/domain/Kitchen/ShoppingList.aggregate";
import { atWallClock } from "@gloups/domain/rules/calendar";
import { planOf } from "@gloups/domain/rules/planned";
import { FREE_QUESTIONS_PER_WEEK } from "@gloups/domain/rules/quota";
import { settled } from "@gloups/domain/testing/turns";
import * as Arr from "effect/Array";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { Locator, TestHost } from "effect/ui/testing";

import { KitchenTab } from "../../src/pages/tabs/Kitchen.ts";
import { AppRoute } from "../../src/routes.ts";
import { labelled, say } from "../kit/bench.ts";
import { eventually, logged, monday, sam } from "../sync/journal.ts";
import { Cook, dal, done, part, spend } from "./kitchen.ts";
import { alerts, answer, layer, makeKitchen, shows } from "./phone.ts";

const wednesday = "2026-12-23";

const soup = {
  write: PlanMeal.make({
    day: dayOf(sam, wednesday),
    mealType: "dinner",
    plan: planOf({
      batchId: null,
      ingredients: [{ alternative: null, name: "Leeks", quantity: "3" }],
      title: "Leek soup",
      totalKcal: 300,
    }),
  }),
};

const tab = Effect.gen(function* () {
  const kitchen = yield* makeKitchen;
  const drawn = yield* kitchen.open((h) =>
    KitchenTab(h, { props: { evenings: 0 } })
  );
  yield* shows(drawn, Locator.text("Your week"));

  return { ...kitchen, ...drawn, drawn };
});

/** What is on the shopping list, as the server has it. */
const list = Effect.map(
  ShoppingList.use((lists) => lists.get(sam)),
  ({ items }) => Arr.map(items, ({ name }) => name)
);

/** What was eaten today, and what Wednesday holds, eaten or not. */
const eaten = Day.use((days) => days.get(monday)).pipe(
  Effect.map(({ meals }) => Arr.map(meals, ({ title }) => title))
);
const planned = Day.use((days) => days.get(soup.write.day)).pipe(
  Effect.map(({ plans }) =>
    Arr.map(plans, ({ doneMealId, title }) => [title, doneMealId !== null])
  )
);

suite(layer, { buildPerTest: true })("the kitchen tab", (it) => {
  it.effect("shows a week with nothing planned", () =>
    Effect.gen(function* () {
      const { play, press, went } = yield* tab;
      yield* play.expect(Locator.text("nothing planned")).toExist();
      yield* play.expect(labelled("Plan a meal for tomorrow")).toExist();
      yield* play.expect(labelled("Start the week over")).toBeAbsent();

      yield* press("Plan my week");
      yield* press("Your grocery list, nothing to get");
      expect(went).toStrictEqual([AppRoute.Week(), AppRoute.Courses()]);
    })
  );

  it.effect("plans an idea and its shopping, as soon as it is written", () =>
    Effect.gen(function* () {
      const { drawn, play, press } = yield* tab;
      const cook = yield* Cook;
      yield* press("Plan a meal for tomorrow");
      yield* play.expect(Locator.text("Lunch, tomorrow")).toExist();
      yield* shows(drawn, Locator.text(/^Uses 1 request/u));

      yield* press("See three ideas");
      yield* play.expect(labelled("Being prepared")).toHaveCount(3);
      yield* cook.says(part(dal));
      yield* shows(drawn, labelled("Plan Lentil dal"));
      yield* play.expect(labelled("Being prepared")).toHaveCount(2);

      yield* press("Plan Lentil dal");
      yield* shows(drawn, labelled("tomorrow, Planned lunch, Lentil dal"));
      yield* shows(drawn, labelled("Your grocery list, 2 items to get"));
      yield* play.expect(Locator.text("Lunch, tomorrow")).toBeAbsent();
    })
  );

  it.effect("keeps the ideas of a moment for whoever closes the sheet", () =>
    Effect.gen(function* () {
      const { drawn, play, press } = yield* tab;
      const cook = yield* Cook;
      yield* press("Plan a meal for tomorrow");
      yield* press("See three ideas");
      yield* press("OK");
      yield* cook.says(part(dal), done([dal]));

      yield* press("Plan a meal for tomorrow");
      yield* shows(drawn, labelled("Plan Lentil dal"));
      // It comes with the last idea, which can be a moment after the first.
      yield* shows(drawn, labelled("More ideas, 1 request"));
      yield* play.expect(labelled("Being prepared")).toBeAbsent();

      // Another moment has none yet.
      yield* press("Change the moment");
      yield* press("Dinner");
      yield* play.expect(labelled("See three ideas")).toExist();
    })
  );

  it.effect("keeps to the ideas asked for last, however late a reply is", () =>
    Effect.gen(function* () {
      const { drawn, network, play, press } = yield* tab;
      const cook = yield* Cook;
      const replied = yield* Deferred.make<void>();
      network.slow.set("AskKitchen", Deferred.await(replied));
      yield* press("Plan a meal for tomorrow");
      yield* press("See three ideas");
      yield* cook.says(part({ ...dal, title: "Lunch dish" }), done([dal]));

      yield* press("Change the moment");
      yield* press("Dinner");
      yield* press("See three ideas");
      yield* cook.says(part({ ...dal, title: "Dinner dish" }), done([dal]));
      yield* shows(drawn, labelled("Plan Dinner dish"));

      yield* Deferred.succeed(replied, undefined);
      yield* settled;
      yield* TestHost.settle;
      yield* play.expect(labelled("Plan Dinner dish")).toExist();
      yield* play.expect(labelled("Plan Lunch dish")).toBeAbsent();
    })
  );

  it.effect("does not take a late failure for that of the last ideas", () =>
    Effect.gen(function* () {
      const { drawn, network, play, press } = yield* tab;
      const cook = yield* Cook;
      network.slow.set("AskKitchen", Effect.never);
      yield* press("Plan a meal for tomorrow");
      yield* press("See three ideas");
      yield* cook.says(part({ ...dal, title: "Lunch dish" }), done([dal]));

      yield* press("Change the moment");
      yield* press("Dinner");
      yield* press("See three ideas");
      yield* cook.says(part({ ...dal, title: "Dinner dish" }), done([dal]));
      yield* shows(drawn, labelled("Plan Dinner dish"));
      yield* TestClock.adjust("31 seconds");
      yield* TestHost.settle;
      yield* play.expect(labelled("Plan Dinner dish")).toExist();
    })
  );

  it.effect("shows two ideas of the same name", () =>
    Effect.gen(function* () {
      const { drawn, play, press } = yield* tab;
      yield* press("Plan a meal for tomorrow");
      yield* press("See three ideas");
      yield* Cook.use(({ says }) =>
        says(part(dal), part(dal), done([dal, dal]))
      );
      yield* shows(drawn, labelled("More ideas, 1 request"));
      yield* play.expect(labelled("Plan Lentil dal")).toHaveCount(2);
    })
  );

  it.effect("says why no idea came, and asks again under a new name", () =>
    Effect.gen(function* () {
      const { drawn, press } = yield* tab;
      const cook = yield* Cook;
      yield* press("Plan a meal for tomorrow");
      yield* press("See three ideas");
      yield* cook.says({ _tag: "Broke" });
      yield* shows(drawn, Locator.text(/^I couldn’t come up/u));

      yield* press("See three ideas");
      yield* cook.says({ _tag: "Broke", code: "ai_used_up" });
      yield* shows(drawn, Locator.text(/^The AI is unavailable for now/u));

      yield* press("See three ideas");
      yield* cook.says(part(dal), done([dal]));
      yield* shows(drawn, labelled("Plan Lentil dal"));
    })
  );

  it.effect("says why the third idea is missing", () =>
    Effect.gen(function* () {
      const { drawn, play, press } = yield* tab;
      const cook = yield* Cook;
      yield* press("Plan a meal for tomorrow");
      yield* press("See three ideas");
      yield* cook.says(part(dal), { _tag: "Broke", code: "ai_overloaded" });
      yield* shows(drawn, Locator.text(/^Some ideas couldn’t be prepared/u));
      yield* play.expect(labelled("Plan Lentil dal")).toExist();

      yield* press("More ideas, 1 request");
      yield* cook.says(part(dal), { _tag: "Broke", code: "ai_used_up" });
      yield* shows(drawn, Locator.text(/^The AI is unavailable for now/u));
      yield* play.expect(labelled("Plan Lentil dal")).toExist();

      // Refused again, it takes away none of those already there.
      yield* press("More ideas, 1 request");
      yield* cook.says({ _tag: "Broke", code: "ai_used_up" });
      yield* shows(drawn, Locator.text(/^The AI is unavailable for now/u));
      yield* shows(drawn, labelled("Plan Lentil dal"));

      // Some of the free AI can be back at any moment.
      yield* press("More ideas, 1 request");
      yield* cook.says(part(dal), done([dal]));
      yield* shows(drawn, labelled("More ideas, 1 request"));
      yield* play
        .expect(Locator.text(/^The AI is unavailable for now/u))
        .toBeAbsent();
    })
  );

  it.effect("opens on tonight's ideas for whoever came from Today", () =>
    Effect.gen(function* () {
      const kitchen = yield* makeKitchen;
      const drawn = yield* kitchen.open((h, said) => [
        h.view
          .prop("accessibilityLabel", "See")
          .on("press", () => say("evening")),
        KitchenTab(h, { props: { evenings: said.length } }),
      ]);
      yield* shows(drawn, Locator.text("Your week"));
      yield* drawn.press("See");
      yield* shows(drawn, Locator.text("Dinner, today"));
      yield* drawn.play.expect(labelled("See three ideas")).toExist();
    })
  );

  it.effect("offers dinner once lunch is over", () =>
    Effect.gen(function* () {
      const { drawn, play, press } = yield* tab;
      yield* TestClock.setTime(
        atWallClock("2026-12-21", 21 * 60, "Europe/Paris")
      );
      yield* TestClock.adjust("1 minute");
      yield* press("Plan a meal for today");
      yield* shows(drawn, Locator.text("Dinner, today"));
      yield* play.expect(Locator.text("Lunch, today")).toBeAbsent();
    })
  );

  it.effect("says it when no request is left this week", () =>
    Effect.gen(function* () {
      yield* spend(FREE_QUESTIONS_PER_WEEK);
      const { drawn, play, press } = yield* tab;
      yield* press("Plan a meal for tomorrow");
      yield* press("See three ideas");

      yield* shows(drawn, Locator.text(/^You’ve used this week/u));
      yield* play.expect(labelled("See three ideas")).toBeAbsent();
    })
  );

  it.effect("plans a meal eaten often, with no network", () =>
    Effect.gen(function* () {
      const { did, drawn, network, play, press } = yield* tab;
      yield* did(
        { write: logged({ mealId: "m-1" }) },
        { write: logged({ mealId: "m-2" }) }
      );
      yield* press("Plan a meal for tomorrow");
      yield* press("My meals");
      yield* shows(drawn, labelled("Plan Rice"));
      yield* play.expect(Locator.text("2 times")).toExist();

      network.up = false;
      yield* press("Plan Rice");
      yield* shows(drawn, labelled("tomorrow, Planned lunch, Rice"));
    })
  );

  it.effect("eats a planned meal today, whatever day it was for", () =>
    Effect.gen(function* () {
      const { did, drawn, play, press } = yield* tab;
      yield* did(soup);
      yield* shows(drawn, Locator.text("1 meal planned"));
      yield* press("Wednesday 23, Planned dinner, Leek soup");
      yield* press("I ate it");

      yield* shows(drawn, Locator.text("nothing planned"));
      yield* play.expect(labelled("I ate it")).toBeAbsent();
      yield* TestClock.adjust("1 second");
      yield* eventually(eaten, ["Leek soup"]);
    })
  );

  it.effect("buys what a planned meal needs, and takes it off the week", () =>
    Effect.gen(function* () {
      const { did, drawn, press } = yield* tab;
      yield* did(soup);
      yield* shows(drawn, Locator.text("1 meal planned"));
      yield* press("Wednesday 23, Planned dinner, Leek soup");
      yield* press("Add to groceries");
      yield* shows(drawn, labelled("Your grocery list, 1 item to get"));
      // The phone shows it at once, and sends it after.
      yield* eventually(list, ["Leeks"]);

      yield* press("Wednesday 23, Planned dinner, Leek soup");
      yield* press("Remove this planned meal");
      yield* answer("Remove");
      yield* shows(drawn, Locator.text("nothing planned"));
      yield* shows(drawn, labelled("Your grocery list, 1 item to get"));
    })
  );

  it.effect("changes a planned meal once its sheet has gone", () =>
    Effect.gen(function* () {
      const { did, drawn, play, press } = yield* tab;
      yield* did(soup);
      yield* shows(drawn, Locator.text("1 meal planned"));
      yield* press("Wednesday 23, Planned dinner, Leek soup");
      yield* press("Change this meal");
      yield* play.expect(Locator.tag("modal")).toBeAbsent();

      yield* TestClock.adjust("600 millis");
      yield* play.expect(Locator.text("Dinner, Wednesday 23")).toExist();
      yield* play.expect(Locator.tag("modal")).toHaveCount(1);
    })
  );

  it.effect("starts over with a meal the server has not heard of yet", () =>
    Effect.gen(function* () {
      const { did, drawn, network, play, press } = yield* tab;
      network.up = false;
      yield* did(soup);
      yield* shows(drawn, Locator.text("1 meal planned"));

      // The network is back, and the meal waits a minute to be sent again.
      network.up = true;
      yield* press("Start the week over");
      yield* answer("Clear everything");
      yield* shows(drawn, Locator.text("nothing planned"));
      yield* TestClock.adjust("2 minutes");
      yield* settled;
      yield* play.expect(Locator.text("nothing planned")).toExist();
    })
  );

  it.effect("starts over without losing a meal eaten with no network", () =>
    Effect.gen(function* () {
      const { did, drawn, network, press } = yield* tab;
      yield* did(soup, {
        write: PlanMeal.make({ ...soup.write, mealType: "lunch" }),
      });
      yield* eventually(planned, [
        ["Leek soup", false],
        ["Leek soup", false],
      ]);
      yield* shows(drawn, Locator.text("2 meals planned"));
      network.up = false;
      yield* press("Wednesday 23, Planned dinner, Leek soup");
      yield* press("I ate it");
      yield* shows(drawn, Locator.text("1 meal planned"));

      network.up = true;
      yield* press("Start the week over");
      yield* answer("Clear everything");
      yield* shows(drawn, Locator.text("nothing planned"));
      yield* eventually(eaten, ["Leek soup"]);
      // Its plan was still there to become a meal.
      yield* eventually(planned, [["Leek soup", true]]);
    })
  );

  it.effect("says that it is busy until the week is cleared", () =>
    Effect.gen(function* () {
      const { did, drawn, network, press, props } = yield* tab;
      const replied = yield* Deferred.make<void>();
      network.slow.set("PlanMeal", Deferred.await(replied));
      yield* did(soup);
      yield* shows(drawn, Locator.text("1 meal planned"));

      yield* press("Start the week over");
      yield* answer("Clear everything");
      expect(props(labelled("Start the week over"))).toMatchObject({
        accessibilityState: { busy: true, disabled: true },
      });
      yield* Deferred.succeed(replied, undefined);
      yield* shows(drawn, Locator.text("nothing planned"));
    })
  );

  it.effect("starts the week over, once the person is sure", () =>
    Effect.gen(function* () {
      const { did, drawn, network, play, press } = yield* tab;
      yield* did(soup);
      yield* shows(drawn, Locator.text("1 meal planned"));

      yield* press("Start the week over");
      yield* answer("Keep");
      yield* play.expect(Locator.text("1 meal planned")).toExist();

      network.up = false;
      yield* press("Start the week over");
      yield* answer("Clear everything");
      yield* eventually(
        Effect.map(alerts, (titles) => titles.at(-1)),
        "The server didn't answer. Try again in a moment."
      );
      yield* answer("OK");

      network.up = true;
      yield* press("Start the week over");
      yield* answer("Clear everything");
      yield* TestHost.settle;
      yield* shows(drawn, Locator.text("nothing planned"));
    })
  );
});
