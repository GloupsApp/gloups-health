// The whole journal in this process, with a kitchen whose answers a test tells one by one.
import * as Domain from "@alchemy.run/domain";
import { AiFailure } from "@gloups/domain/Ai/Failure";
import type { MealIdea, WeekMeal } from "@gloups/domain/Ai/MealIdea";
import { PlanWriter } from "@gloups/domain/Ai/PlanWriter";
import type { Written } from "@gloups/domain/Ai/Written";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Gloups, GloupsHandlers } from "@gloups/domain/Gloups.model";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import type { BatchPlan, BatchRecipe } from "@gloups/domain/rules/batch";
import { Session } from "@gloups/domain/Session.middleware";
import { Silence } from "@gloups/domain/testing/silence";
import { Throttle } from "@gloups/domain/Throttle.middleware";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import { sam } from "../sync/journal.ts";

type Said =
  | Written<MealIdea, readonly MealIdea[]>
  | Written<WeekMeal, readonly WeekMeal[]>
  | Written<BatchRecipe, BatchPlan>
  | { readonly _tag: "Broke" };

/** The writer of the kitchen: it answers what a test says, when it says it. */
export class Cook extends Context.Service<
  Cook,
  { readonly says: (...said: readonly Said[]) => Effect.Effect<void> }
>()("@gloups/mobile/test/plans/kitchen/Cook") {}

const cook = Layer.effectContext(
  Effect.gen(function* () {
    const answers = yield* Queue.unbounded<Said>();

    const answer = <Part, Whole>() =>
      Stream.fromQueue(answers).pipe(
        Stream.mapEffect((said) =>
          said._tag === "Broke"
            ? AiFailure.make({ code: "ai_failed" })
            : // SAFETY: a test says what the question it asked calls for.
              Effect.succeed(said as Written<Part, Whole>)
        ),
        Stream.takeUntil(({ _tag }) => _tag === "Done")
      );

    return Context.make(
      Cook,
      Cook.of({
        says: (...said) => Effect.asVoid(Queue.offerAll(answers, said)),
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
