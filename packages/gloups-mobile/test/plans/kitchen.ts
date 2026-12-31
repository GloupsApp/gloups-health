// The whole journal in this process, with a kitchen whose answers a test tells one by one.
import * as Domain from "@alchemy.run/domain";
import { type AiCode, AiFailure } from "@gloups/domain/Ai/Failure";
import type { MealIdea, WeekMeal } from "@gloups/domain/Ai/MealIdea";
import { PlanWriter } from "@gloups/domain/Ai/PlanWriter";
import type { Written } from "@gloups/domain/Ai/Written";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Gloups, GloupsHandlers } from "@gloups/domain/Gloups.model";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { AskKitchen } from "@gloups/domain/Kitchen/AskKitchen.command";
import { ConfirmBatch } from "@gloups/domain/Kitchen/ConfirmBatch.command";
import { Cooking } from "@gloups/domain/Kitchen/Cooking.aggregate";
import { KitchenRunId } from "@gloups/domain/Kitchen/KitchenRun.id";
import { ShoppingList } from "@gloups/domain/Kitchen/ShoppingList.aggregate";
import type { BatchPlan, BatchRecipe } from "@gloups/domain/rules/batch";
import { Session } from "@gloups/domain/Session.middleware";
import { Silence } from "@gloups/domain/testing/silence";
import { Throttle } from "@gloups/domain/Throttle.middleware";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { isTagged } from "effect/Predicate";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import { eventually, sam, setClock } from "../sync/journal.ts";

type Said =
  | Written<MealIdea, readonly MealIdea[]>
  | Written<WeekMeal, readonly WeekMeal[]>
  | Written<BatchRecipe, BatchPlan>
  | { readonly _tag: "Broke"; readonly code?: AiCode };

/** The writer of the kitchen: it answers what a test says, when it says it. */
export class Cook extends Context.Service<
  Cook,
  {
    /** Answers whoever asked, and waits until they heard it all. */
    readonly says: (...said: readonly Said[]) => Effect.Effect<void>;
  }
>()("@gloups/mobile/test/plans/kitchen/Cook") {}

const cook = Layer.effectContext(
  Effect.gen(function* () {
    const answers = yield* Queue.unbounded<Said>();

    const answer = <Part, Whole>() =>
      Stream.fromQueue(answers).pipe(
        Stream.mapEffect((said) =>
          isTagged(said, "Broke")
            ? AiFailure.make({ code: said.code ?? "ai_failed" })
            : // SAFETY: a test says what the question it asked calls for.
              Effect.succeed(said as Written<Part, Whole>)
        ),
        Stream.takeUntil(({ _tag }) => _tag === "Done")
      );

    return Context.make(
      Cook,
      Cook.of({
        // Whoever asks next must not hear them.
        says: (...said) =>
          Queue.offerAll(answers, said).pipe(
            Effect.andThen(eventually(Queue.size(answers), 0))
          ),
      })
    ).pipe(
      Context.add(
        PlanWriter,
        PlanWriter.of({ batch: answer, ideas: answer, week: answer })
      )
    );
  })
);

export const kitchen = GloupsApi.layerClientInProcess.pipe(
  Layer.provide([
    Layer.succeed(Session, (effect) =>
      Effect.provideService(effect, CurrentPerson, { personId: sam })
    ),
    Layer.succeed(Throttle, (effect) => effect),
  ]),
  Layer.provideMerge(Gloups.layer(GloupsHandlers)),
  Layer.provideMerge(cook),
  Layer.provide([Domain.InMemory, Silence])
);

export const dal: MealIdea = {
  appliances: ["hob"],
  carbG: 60,
  fatG: 12,
  fiberG: 14,
  ingredients: [
    { alternative: null, name: "Lentils", quantity: "180 g" },
    { alternative: "cream", name: "Coconut milk", quantity: "20 cl" },
  ],
  minutes: 25,
  proteinG: 24,
  steps: ["Rinse the lentils", "Simmer"],
  title: "Lentil dal",
  totalKcal: 420,
  why: "Creamy, with a kick of ginger",
};

export const part = <Part>(said: Part) =>
  ({ _tag: "Part", part: said }) as const;
export const done = <Whole>(value: Whole) =>
  ({ _tag: "Done", model: "a-model", value }) as const;

const dish: BatchRecipe = {
  appliances: ["hob"],
  carbG: 60,
  fatG: 12,
  fiberG: 14,
  finish: null,
  freezes: true,
  mealType: "lunch",
  portions: 6,
  proteinG: 28,
  reheat: "3 min in the microwave",
  title: "Chili",
  totalKcal: 560,
  why: "Smoky and slow",
};

export const chili = dish;
export const chicken: BatchRecipe = {
  ...dish,
  finish: "Add the parsley",
  freezes: false,
  mealType: "dinner",
  title: "Roast chicken",
};

/** A chili for the lunches and a chicken for the dinners. */
export const dishes: BatchPlan = {
  recipes: [chili, chicken],
  shopping: [
    { alternative: null, name: "Red beans", quantity: "2", recipes: [0] },
    { alternative: "turkey", name: "Chicken", quantity: "300 g", recipes: [1] },
    { alternative: null, name: "Onions", quantity: "3", recipes: [0, 1] },
  ],
  steps: [
    {
      appliance: "oven",
      minutes: 40,
      passive: true,
      recipe: 1,
      text: "Roast the chicken",
    },
    {
      appliance: "hob",
      minutes: 10,
      passive: false,
      recipe: 0,
      text: "Brown the onions",
    },
  ],
};

/** One dish to take the place of the chili. */
export const curry: BatchPlan = {
  recipes: [{ ...chili, title: "Chickpea curry" }],
  shopping: [
    { alternative: null, name: "Chickpeas", quantity: "400 g", recipes: [0] },
  ],
  steps: [
    {
      appliance: "hob",
      minutes: 20,
      passive: true,
      recipe: 0,
      text: "Simmer the curry",
    },
  ],
};

/** Lunches and dinners of the three days from a Tuesday of cooking, and one box too far for the fridge. */
export const request = {
  cookDate: "2026-12-22",
  inBox: false,
  people: 2,
  slots: [
    { date: "2026-12-22", mealType: "lunch" },
    { date: "2026-12-22", mealType: "dinner" },
    { date: "2026-12-23", mealType: "lunch" },
    { date: "2026-12-26", mealType: "dinner" },
    { date: "2026-12-27", mealType: "lunch" },
  ],
} as const;

/**
 * Asks for that session, as the week page does. The clock is set first: moved
 * later, it would tick through all the years since 1970.
 */
export const askForBatch = Effect.andThen(
  setClock,
  Effect.suspend(() => askAs("batch-1"))
);

/** The same, under a name of its own. */
export const askAs = Effect.fnUntraced(function* (name: string) {
  yield* GloupsApi.Client.use((api) =>
    api.AskKitchen(
      AskKitchen.make({
        language: "en",
        run: KitchenRunId.make(`${sam}.${name}`),
        wish: { _tag: "Batch", ...request },
      }),
      { commandId: name }
    )
  );
});

/** That session, written and said yes to: its boxes are planned and its shopping is on the list. */
export const confirmBatch = Effect.gen(function* () {
  const { says } = yield* Cook;
  yield* askForBatch;
  yield* says(done(dishes));
  const written = Cooking.use((all) => all.get(sam)).pipe(
    Effect.map(({ draft }) => draft?.id ?? null)
  );
  yield* eventually(written, "batch-1");
  yield* GloupsApi.Client.use((api) =>
    api.ConfirmBatch(
      ConfirmBatch.make({ batchId: "batch-1", language: "en", person: sam }),
      { commandId: "yes-1" }
    )
  );
  yield* eventually(
    ShoppingList.use((lists) => lists.get(sam)).pipe(
      Effect.map(({ items }) => items.length)
    ),
    dishes.shopping.length
  );
});

/** Asks as many questions as said, out of those of the week. */
export const spend = (questions: number) =>
  Effect.gen(function* () {
    yield* setClock;
    const api = yield* GloupsApi.Client;
    yield* Effect.forEach(
      Arr.range(1, questions),
      (n) =>
        api.AskKitchen(
          AskKitchen.make({
            language: "en",
            run: KitchenRunId.make(`${sam}.spent-${n}`),
            wish: { _tag: "Ideas", date: "2026-12-24", mealType: "lunch" },
          }),
          { commandId: `spent-${n}` }
        ),
      { concurrency: 1, discard: true }
    );
  });
