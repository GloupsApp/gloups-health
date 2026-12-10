import {
  mealSchema,
  parse,
  plannedListSchema,
  plannedMealSchema,
} from "@gloups/contracts";
import type {
  Meal,
  MealType,
  PlannedMeal,
  PlannedMealInput,
} from "@gloups/contracts";
import { create } from "zustand";

import { apiFetch } from "@/api/client";
import { mirrorMealToHealth } from "@/health/sync";

interface PlannedState {
  /** What is planned over the days asked for, oldest first. */
  planned: PlannedMeal[];
  load: (from: string, to: string) => Promise<void>;
  plan: (input: PlannedMealInput) => Promise<PlannedMeal | null>;
  /** The same, from a meal already eaten: its figures come with it. */
  planFromMeal: (
    date: string,
    mealType: MealType,
    mealId: string
  ) => Promise<PlannedMeal | null>;
  remove: (id: string) => Promise<void>;
  /** The days back to empty, save what is already eaten. */
  clear: (from: string, to: string) => Promise<void>;
  /** Cooked and eaten: the plan becomes a meal of the journal. */
  eaten: (id: string) => Promise<Meal | null>;
}

export const usePlannedStore = create<PlannedState>((set, get) => ({
  clear: async (from, to) => {
    set((state) => ({
      planned: state.planned.filter(
        (meal) => meal.doneMealId !== null || meal.date < from || meal.date > to
      ),
    }));

    try {
      await apiFetch(`/planned?from=${from}&to=${to}`, { method: "DELETE" });
    } catch {
      // The next read brings them back, which is the right failure.
    }
  },

  eaten: async (id) => {
    try {
      const meal = parse(
        mealSchema,
        await apiFetch(`/planned/${id}/eaten`, { method: "POST" })
      );

      set((state) => ({
        planned: state.planned.filter((one) => one.id !== id),
      }));
      mirrorMealToHealth(meal);

      return meal;
    } catch {
      return null;
    }
  },

  load: async (from, to) => {
    try {
      const body = await apiFetch(`/planned?from=${from}&to=${to}`);
      const { planned } = parse(plannedListSchema, body);

      // The same week keeps the same array, so the days drawn from it stay still.
      if (JSON.stringify(planned) !== JSON.stringify(get().planned)) {
        set({ planned });
      }
    } catch {
      // The week on screen stays as it was.
    }
  },

  plan: async (input) => {
    try {
      const body = await apiFetch("/planned", {
        body: JSON.stringify(input),
        headers: { "content-type": "application/json" },
        method: "POST",
      });

      const saved = parse(plannedMealSchema, body);
      // One meal per slot, here as on the server.
      set((state) => ({
        planned: [
          ...state.planned.filter(
            (meal) =>
              meal.date !== saved.date || meal.mealType !== saved.mealType
          ),
          saved,
        ],
      }));

      return saved;
    } catch {
      return null;
    }
  },

  planFromMeal: async (date, mealType, mealId) => {
    try {
      const body = await apiFetch("/planned", {
        body: JSON.stringify({ date, mealId, mealType }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });

      const saved = parse(plannedMealSchema, body);
      set((state) => ({
        planned: [
          ...state.planned.filter(
            (meal) =>
              meal.date !== saved.date || meal.mealType !== saved.mealType
          ),
          saved,
        ],
      }));

      return saved;
    } catch {
      return null;
    }
  },

  planned: [],

  remove: async (id) => {
    set((state) => ({
      planned: state.planned.filter((meal) => meal.id !== id),
    }));

    try {
      await apiFetch(`/planned/${id}`, { method: "DELETE" });
    } catch {
      // The next read brings it back, which is the right failure.
    }
  },
}));
