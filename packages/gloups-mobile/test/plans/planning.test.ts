import { describe, expect, it } from "@effect/vitest";
import * as Str from "effect/String";

import { planIdea } from "../../src/plans/planning.ts";
import { sam } from "../sync/journal.ts";
import { dal } from "./kitchen.ts";

describe("an idea that is planned", () => {
  it("buys its ingredients under the very title of its plan", () => {
    // The model is told of no longest title, and a plan has one.
    const idea = { ...dal, title: Str.repeat(80)("Dal ") };
    const [plan, shopping] = planIdea({
      date: "2026-12-22",
      idea,
      mealType: "lunch",
      person: sam,
    });
    const title = Str.slice(0, 200)(idea.title);

    expect(plan?.write).toMatchObject({
      _tag: "PlanMeal",
      plan: { description: dal.why, minutes: 25, steps: dal.steps, title },
    });
    expect(shopping?.write).toMatchObject({
      _tag: "StockUp",
      lines: [{ name: "Lentils" }, { name: "Coconut milk" }],
      plannedFor: { date: "2026-12-22", mealType: "lunch", title },
    });
  });
});
