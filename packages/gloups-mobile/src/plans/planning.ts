// The writes that put a meal on the week.
import type { Draft } from "@gloups/client/Write";
import { dayOf } from "@gloups/domain/Day/Day.id";
import type { DayMeal } from "@gloups/domain/Day/Meal";
import { PlanMeal } from "@gloups/domain/Day/PlanMeal.command";
import { RemovePlan } from "@gloups/domain/Day/RemovePlan.command";
import type { Slot } from "@gloups/domain/Kitchen/CookingSession";
import { fittedLines, fittedPlan } from "@gloups/domain/Kitchen/fitted";
import { StockUp } from "@gloups/domain/Kitchen/StockUp.command";
import type { Idea } from "@gloups/domain/Kitchen/Wish";
import type { PersonId } from "@gloups/domain/Person.id";
import { totalsOf } from "@gloups/domain/rules/meal";
import {
  dishOf,
  type Plan,
  planFromMeal,
  planOf,
} from "@gloups/domain/rules/planned";
import * as Arr from "effect/Array";

interface Place extends Slot {
  readonly person: PersonId;
}

/** Puts what a planned meal needs on the list, but for what is at home. */
export const stockUp = ({
  date,
  mealType,
  person,
  plan,
}: Place & {
  readonly plan: Pick<Plan, "ingredients" | "title">;
}): Draft => ({
  write: StockUp.make({
    batchId: null,
    lines: fittedLines(
      Arr.map(plan.ingredients, (line) => ({ ...line, usedFor: null }))
    ),
    person,
    plannedFor: { date, mealType, title: plan.title },
    weekId: null,
  }),
});

const planned = ({ date, mealType, person }: Place, plan: Plan) =>
  PlanMeal.make({
    day: dayOf(person, date),
    mealType,
    plan: fittedPlan(plan),
  });

/** An idea as it stands, and its shopping. */
export const planIdea = ({
  idea,
  ...place
}: Place & { readonly idea: Idea }): readonly Draft[] => {
  const { appliances: _appliances, why, ...said } = idea;
  const write = planned(place, planOf({ ...said, description: why }));

  // Under the title of the plan: the lines of another dish are not its own.
  return [{ write }, stockUp({ ...place, plan: write.plan })];
};

/** A meal eaten before: its figures are known, and there is nothing to buy. */
export const planHabit = ({
  meal,
  ...place
}: Place & { readonly meal: DayMeal }): readonly Draft[] => [
  {
    write: planned(
      place,
      planFromMeal({ title: meal.title, ...totalsOf(meal) })
    ),
  },
];

/** Takes off the dish on the screen: another put there since stays. */
export const unplan = ({
  date,
  mealType,
  person,
  plan,
}: Place & { readonly plan: Plan }): readonly Draft[] => [
  {
    write: RemovePlan.make({
      day: dayOf(person, date),
      dish: dishOf(plan),
      mealType,
    }),
  },
];
