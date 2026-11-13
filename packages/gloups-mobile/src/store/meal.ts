import { mealSchema, parse } from "@gloups/contracts";
import type {
  FavoriteLine,
  Meal,
  MealType,
  ScaleSize,
} from "@gloups/contracts";
import { create } from "zustand";

import { apiFetch } from "@/api/client";
import {
  addMealItems,
  removeMealItem,
  resizeMealItem,
  confirmCooking,
  rescaleMeal,
  setMealMoment,
  setMealTime,
  splitMeal,
  confirmMealItem,
  swapMealItem,
} from "@/api/meals";
import { getHealthBridge } from "@/health/bridge";
import { forgetMealInHealth, mirrorMealToHealth } from "@/health/sync";

import { useDayStore } from "./day";
import { useHistoryStore } from "./history";

type Status = "idle" | "loading" | "ready" | "saving" | "gone" | "error";

interface MealStore {
  status: Status;
  meal: Meal | null;
  load: (id: string) => Promise<void>;
  setMealType: (type: MealType) => Promise<void>;
  correct: (text: string) => Promise<void>;
  swapItem: (itemId: string, name: string) => Promise<void>;
  /** Vouches for a line the model could not name, so its calories count. */
  confirmItem: (itemId: string) => Promise<void>;
  resizeItem: (
    itemId: string,
    quantity: number,
    unit?: string
  ) => Promise<void>;
  addItems: (
    input: { text: string } | { items: FavoriteLine[] }
  ) => Promise<boolean>;
  removeItem: (itemId: string) => Promise<void>;
  /** Moves one food out into a meal of its own. */
  detachItem: (itemId: string) => Promise<void>;
  /** Pulls a whole step of the occasion out into a meal of its own. */
  detachStep: (itemIds: string[]) => Promise<void>;
  setTime: (eatenAt: Date) => Promise<void>;
  /** Says the reference the photo used was smaller or larger than assumed. */
  rescale: (size: ScaleSize) => Promise<void>;
  /** Confirms or denies the cooking fat the estimate assumed. */
  answerCooking: (fat: boolean) => Promise<void>;
  remove: (id: string) => Promise<boolean>;
  reset: () => void;
}

/**
 * Health and the journal hear about every edit: a portion or an hour put right
 * here would otherwise stay wrong in Santé and in the days listed below today.
 */
const mirrored = (meal: Meal): Meal => {
  mirrorMealToHealth(meal);
  useHistoryStore.getState().put(meal);

  return meal;
};

export const useMealStore = create<MealStore>((set, get) => ({
  addItems: async (input) => {
    const current = get().meal;

    if (!current) {
      return false;
    }

    set({ status: "saving" });

    try {
      const { meal } = await addMealItems(current.id, input);
      set({ meal: mirrored(meal), status: "ready" });

      return true;
    } catch {
      set({ meal: current, status: "error" });

      return false;
    }
  },
  answerCooking: async (fat) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    try {
      set({ meal: mirrored(await confirmCooking(current.id, fat)) });
    } catch {
      // The question stays asked.
    }
  },
  confirmItem: async (itemId) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    try {
      set({ meal: mirrored(await confirmMealItem(current.id, itemId)) });
    } catch {
      set({ status: "error" });
    }
  },
  correct: async (text) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    set({ status: "saving" });

    try {
      const payload = await apiFetch<{ meal: unknown }>(
        `/meals/${current.id}/correct`,
        {
          body: JSON.stringify({ text }),
          headers: { "content-type": "application/json" },
          method: "POST",
        }
      );

      set({ meal: mirrored(parse(mealSchema, payload.meal)), status: "ready" });
    } catch {
      set({ meal: current, status: "error" });
    }
  },
  detachItem: async (itemId) => {
    const current = get().meal;

    if (!current || current.items.length < 2) {
      return;
    }

    try {
      const { left, taken } = await splitMeal(current.id, [itemId]);
      mirrored(taken);
      set({ meal: mirrored(left) });
    } catch {
      set({ status: "error" });
    }
  },
  detachStep: async (itemIds) => {
    const current = get().meal;

    if (
      !current ||
      itemIds.length === 0 ||
      itemIds.length >= current.items.length
    ) {
      return;
    }

    try {
      const { left, taken } = await splitMeal(current.id, itemIds);
      mirrored(taken);
      set({ meal: mirrored(left) });
    } catch {
      set({ status: "error" });
    }
  },
  load: async (id) => {
    set({ meal: null, status: "loading" });

    try {
      set({
        meal: parse(mealSchema, await apiFetch<unknown>(`/meals/${id}`)),
        status: "ready",
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      set({ status: message === "api_error_404" ? "gone" : "error" });
    }
  },
  meal: null,
  /**
   * Takes the id rather than reading state: the screen closes first, which
   * clears the store, and the deletion still has to know what to delete.
   */
  remove: async (id) => {
    // Out of the journal at once, today or further down: the list should not
    // wait for the next read to agree with what was just asked.
    useDayStore.getState().invalidate();
    useDayStore.setState((state) =>
      state.summary === null
        ? {}
        : {
            summary: {
              ...state.summary,
              meals: state.summary.meals.filter((meal) => meal.id !== id),
            },
          }
    );
    useHistoryStore.setState((state) => ({
      meals: state.meals.filter((meal) => meal.id !== id),
    }));

    try {
      await apiFetch<unknown>(`/meals/${id}`, { method: "DELETE" });
      void forgetMealInHealth(getHealthBridge(), id);

      return true;
    } catch {
      void useHistoryStore.getState().load();

      return false;
    }
  },
  removeItem: async (itemId) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    try {
      set({ meal: mirrored(await removeMealItem(current.id, itemId)) });
    } catch {
      set({ status: "error" });
    }
  },
  rescale: async (size) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    try {
      set({ meal: mirrored(await rescaleMeal(current.id, size)) });
    } catch {
      // The meal keeps the portions it had.
    }
  },
  reset: () => set({ meal: null, status: "idle" }),
  resizeItem: async (itemId, quantity, unit) => {
    const current = get().meal;

    if (!current || quantity <= 0) {
      return;
    }

    try {
      set({
        meal: mirrored(
          await resizeMealItem(current.id, itemId, quantity, unit)
        ),
      });
    } catch {
      set({ status: "error" });
    }
  },
  setMealType: async (mealType) => {
    const current = get().meal;

    if (!current || current.mealType === mealType) {
      return;
    }

    // Shown straight away: moving a meal between slots is a plain database
    // write and never fails on its own.
    set({ meal: { ...current, mealType } });

    try {
      set({ meal: mirrored(await setMealMoment(current.id, mealType)) });
    } catch {
      set({ meal: current, status: "error" });
    }
  },
  setTime: async (eatenAt) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    try {
      set({ meal: mirrored(await setMealTime(current.id, eatenAt)) });

      // The journal groups by day: a meal moved to another one has to change group.
      if (new Date(current.eatenAt).toDateString() !== eatenAt.toDateString()) {
        void useHistoryStore.getState().load();
      }
    } catch {
      set({ status: "error" });
    }
  },
  status: "idle",
  swapItem: async (itemId, name) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    try {
      set({ meal: mirrored(await swapMealItem(current.id, itemId, name)) });
    } catch {
      set({ status: "error" });
    }
  },
}));
