import { expect, layer as suite } from "@effect/vitest";
import { Account } from "@gloups/domain/Account/Account.aggregate";
import { ChangeKitchen } from "@gloups/domain/Account/ChangeKitchen.command";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import { SaveProfile } from "@gloups/domain/Body/SaveProfile.command";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { PlanMeal } from "@gloups/domain/Day/PlanMeal.command";
import { DEFAULT_KITCHEN } from "@gloups/domain/rules/kitchen";
import { planOf } from "@gloups/domain/rules/planned";
import { FREE_QUESTIONS_PER_WEEK } from "@gloups/domain/rules/quota";
import { settled } from "@gloups/domain/testing/turns";
import * as Arr from "effect/Array";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import { Locator, TestHost } from "effect/ui/testing";

import { WeekPage } from "../../src/pages/week.ts";
import { AppRoute } from "../../src/routes.ts";
import { labelled } from "../kit/bench.ts";
import { eventually, sam } from "../sync/journal.ts";
import { Cook, dal, done, part, spend } from "./kitchen.ts";
import { holds, layer, makeKitchen, shows, wishes } from "./phone.ts";

const asSam = Effect.provideService(CurrentPerson, { personId: sam });

const opened = (kitchen: Effect.Success<typeof makeKitchen>) =>
  Effect.gen(function* () {
    const drawn = yield* kitchen.open((h) => WeekPage(h, {}));
    yield* shows(drawn, Locator.text("Plan my week"));

    return { ...kitchen, ...drawn, drawn };
  });

const page = Effect.flatMap(makeKitchen, opened);

suite(layer, { buildPerTest: true })("the week page", (it) => {
  it.effect("asks for the meals ticked, and shows each as it is written", () =>
    Effect.gen(function* () {
      const { drawn, play, press, went } = yield* page;
      const cook = yield* Cook;
      // Eleven in the morning UTC: breakfast is behind, wherever this runs.
      expect(
        drawn.props(labelled("Breakfast, today"))["accessibilityState"]
      ).toMatchObject({ checked: false, disabled: true });

      yield* press("Lunch, tomorrow");
      yield* press("Breakfast, tomorrow");
      yield* press("Suggest 14 meals");
      yield* shows(drawn, Locator.text("0 of 14"));
      yield* play.expect(labelled("Morning, being prepared")).toExist();

      yield* cook.says(part({ ...dal, slot: 1 }));
      yield* shows(drawn, Locator.text("1 of 14"));
      yield* play
        .expect(labelled("Dinner, Lentil dal, 420 calories"))
        .toExist();

      yield* cook.says(done([]));
      yield* shows(drawn, Locator.text("1 meal planned · 2 items"));
      yield* play.expect(Locator.text(/being prepared/u)).toBeAbsent();
      yield* press("See the grocery list");
      yield* press("See my week");
      expect(went).toStrictEqual([AppRoute.Courses(), "back"]);
    })
  );

  it.effect(
    "leaves out what is planned, and what the person goes without",
    () =>
      Effect.gen(function* () {
        const kitchen = yield* makeKitchen;
        yield* Body.use((bodies) =>
          bodies.send(
            SaveProfile.make({
              person: sam,
              profile: {
                activityLevel: "moderate",
                birthYear: 1992,
                expecting: false,
                goal: "lose",
                heightCm: 180,
                rateKgPerWeek: 0.5,
                sex: "male",
                skippedMoments: ["lunch"],
                targetWeightKg: null,
                timeZone: "Europe/Paris",
                weightKg: 75,
              },
            })
          )
        ).pipe(asSam);
        yield* kitchen.did({
          write: PlanMeal.make({
            day: dayOf(sam, "2026-12-23"),
            mealType: "dinner",
            plan: planOf({ title: "Leek soup", totalKcal: 300 }),
          }),
        });
        const { drawn, play } = yield* opened(kitchen);

        yield* shows(drawn, labelled("Suggest 6 meals"));
        yield* play.expect(Locator.text("planned")).toExist();
      })
  );

  it.effect("opens the session it asked for once the server has it", () =>
    Effect.gen(function* () {
      const { press, went } = yield* page;
      yield* press("In one session, Boxes");
      yield* press("tomorrow");
      yield* press("Make 12 boxes");
      yield* holds(() => {
        expect(went).toStrictEqual([["replaced", AppRoute.Batch()]]);
      });

      const [wish] = yield* wishes;
      expect(wish).toMatchObject({
        _tag: "Batch",
        cookDate: "2026-12-22",
        inBox: false,
        people: 1,
      });
    })
  );

  it.effect("asks for the fresh meals and the boxes of a mixed week", () =>
    Effect.gen(function* () {
      const { drawn, play, press, went } = yield* page;
      yield* press("Mix, Boxes and fresh");
      yield* press("tomorrow");
      yield* play
        .expect(Locator.text("Counts as 2 requests this week"))
        .toExist();
      yield* press("6 boxes and 7 meals");
      yield* holds(() => {
        expect(went).toStrictEqual([["replaced", AppRoute.Batch()]]);
      });
      yield* play.expect(labelled("See my week")).toBeAbsent();
      expect(drawn.props(labelled("6 boxes and 7 meals"))).toMatchObject({
        accessibilityState: { busy: true },
      });

      const asked = yield* wishes;
      expect(
        Arr.map(asked, (wish) =>
          wish !== null && "slots" in wish ? wish.slots.length : 0
        )
      ).toStrictEqual([7, 6]);
      expect(asked).toMatchObject([{ _tag: "Week" }, { _tag: "Batch" }]);
    })
  );

  it.effect("asks for both, though the sheet closes before a reply", () =>
    Effect.gen(function* () {
      const kitchen = yield* makeKitchen;
      const replied = yield* Deferred.make<void>();
      kitchen.network.slow.set("AskKitchen", Deferred.await(replied));
      yield* Effect.scoped(
        Effect.gen(function* () {
          const { press } = yield* opened(kitchen);
          yield* press("Mix, Boxes and fresh");
          yield* press("tomorrow");
          yield* press("6 boxes and 7 meals");
          yield* eventually(
            Effect.map(wishes, (all) => all.length),
            1
          );
          // The reply comes once the sheet has begun to close, and not before.
          yield* Effect.addFinalizer(() =>
            settled.pipe(
              Effect.andThen(Deferred.succeed(replied, undefined)),
              Effect.forkDetach
            )
          );
        })
      );
      yield* eventually(
        Effect.map(wishes, (all) => all.length),
        2
      );
    })
  );

  it.effect("writes the meals of a mixed week whose boxes are refused", () =>
    Effect.gen(function* () {
      yield* spend(FREE_QUESTIONS_PER_WEEK - 1);
      const { drawn, press, went } = yield* page;
      yield* press("Mix, Boxes and fresh");
      yield* press("tomorrow");
      yield* press("6 boxes and 7 meals");
      yield* shows(drawn, Locator.text("0 of 7"));
      yield* shows(
        drawn,
        Locator.text(/^Your requests for the week are used/u)
      );
      expect(went).toStrictEqual([]);
    })
  );

  it.effect("cooks the way it was cooked last time", () =>
    Effect.gen(function* () {
      const kitchen = yield* makeKitchen;
      // As the build before wrote it.
      yield* kitchen.store.set("gloups.weekChoices", '{"mode":"batch"}');
      const { drawn, press, store } = yield* opened(kitchen);
      yield* shows(drawn, Locator.text("I cook on"));

      yield* press("Mix, Boxes and fresh");
      yield* press("Dessert");
      yield* TestHost.settle;
      const kept = yield* store.get("gloups.weekChoices");
      expect(kept).toBe(
        '{"inBox":false,"mixed":["lunch","snack"],"mode":"mixed"}'
      );
    })
  );

  it.effect("asks nothing twice when the answer is lost", () =>
    Effect.gen(function* () {
      const { drawn, network, press } = yield* page;
      const cook = yield* Cook;
      network.up = false;
      yield* press("Suggest 14 meals");
      yield* shows(drawn, Locator.text(/^Your week couldn't be prepared/u));

      network.up = true;
      yield* press("Suggest 14 meals");
      yield* shows(drawn, Locator.text("0 of 14"));
      yield* wishes.pipe(Effect.map((asked) => expect(asked).toHaveLength(1)));

      // Nothing came of it: the choices are back.
      yield* cook.says({ _tag: "Broke" });
      yield* shows(drawn, labelled("Suggest 14 meals"));
      yield* shows(drawn, Locator.text(/^Your week couldn't be prepared/u));
      yield* press("Suggest 14 meals");
      yield* shows(drawn, Locator.text("0 of 14"));
      yield* wishes.pipe(Effect.map((asked) => expect(asked).toHaveLength(2)));

      yield* cook.says({ _tag: "Broke", code: "ai_used_up" });
      yield* shows(drawn, Locator.text(/^The AI is unavailable for now/u));
      yield* shows(drawn, labelled("Suggest 14 meals"));
    })
  );

  it.effect("says why a week has holes, and shows what was written", () =>
    Effect.gen(function* () {
      const { drawn, play, press } = yield* page;
      const cook = yield* Cook;
      yield* press("Suggest 14 meals");
      yield* shows(drawn, Locator.text("0 of 14"));
      yield* cook.says(part({ ...dal, slot: 1 }), {
        _tag: "Broke",
        code: "ai_overloaded",
      });
      yield* shows(drawn, Locator.text("1 meal planned · 2 items"));
      yield* play
        .expect(Locator.text(/^Some meals couldn't be prepared/u))
        .toExist();
      yield* play.expect(labelled("See my week")).toExist();

      yield* press("Prepare the missing meals");
      yield* shows(drawn, Locator.text("0 of 13"));
    })
  );

  it.effect("says that the free AI ran out in the middle of a week", () =>
    Effect.gen(function* () {
      const { drawn, play, press } = yield* page;
      const cook = yield* Cook;
      yield* press("Suggest 14 meals");
      yield* shows(drawn, Locator.text("0 of 14"));
      yield* cook.says(part({ ...dal, slot: 1 }), {
        _tag: "Broke",
        code: "ai_used_up",
      });
      yield* shows(drawn, Locator.text("1 meal planned · 2 items"));
      yield* play
        .expect(Locator.text(/^The AI is unavailable for now/u))
        .toExist();

      // Some of it can be back at any moment.
      yield* press("Prepare the missing meals");
      yield* shows(drawn, Locator.text("0 of 13"));
    })
  );

  it.effect("needs something to cook boxes with", () =>
    Effect.gen(function* () {
      const kitchen = yield* makeKitchen;
      yield* Account.use((accounts) =>
        accounts.send(
          ChangeKitchen.make({
            change: {
              equipment: { add: [], remove: DEFAULT_KITCHEN.equipment },
              household: 2,
            },
            person: sam,
          })
        )
      ).pipe(asSam);
      const { drawn, press, went } = yield* opened(kitchen);
      yield* shows(
        drawn,
        Locator.text(
          "2 at the table · Easygoing · The classics · Say which appliances you have"
        )
      );
      yield* press("In one session, Boxes");
      yield* press("tomorrow");
      expect(drawn.props(labelled("Make 24 boxes"))).toMatchObject({
        accessibilityState: { disabled: true },
      });

      yield* press("Edit your kitchen");
      yield* press("Close");
      expect(went).toStrictEqual([AppRoute.Kitchen(), "back"]);
    })
  );
});
