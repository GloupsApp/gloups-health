import { plannedMealSchema, safeParse } from "@gloups/contracts";
import type { BatchSlot, PlannedMeal } from "@gloups/contracts";
import { create } from "zustand";

import { authHeaders, streamPath } from "@/api/client";
import { streamSse } from "@/api/sse";
import { usePlannedStore } from "@/store/planned";

/** full: every day asked for is already eaten through. */
type Status = "idle" | "writing" | "done" | "error" | "quota" | "full";

interface WeekState {
  status: Status;
  /** The meals written so far, each already planned. */
  meals: PlannedMeal[];
  /** The slots asked for, each waiting for its meal. */
  asked: BatchSlot[];
  /** One question for the whole week: every slot gets its meal. */
  prepare: (slots: BatchSlot[]) => Promise<void>;
  reset: () => void;
}

export const useWeekStore = create<WeekState>((set) => ({
  asked: [],
  meals: [],
  prepare: async (slots) => {
    set({ status: "writing", meals: [], asked: slots });

    try {
      await streamSse({
        url: streamPath("/week"),
        body: { slots },
        headers: await authHeaders(),
        onMessage: (message) => {
          if (message.event === "error") {
            set((state) => ({
              status: state.meals.length > 0 ? "done" : "error",
            }));
            return;
          }
          if (message.event !== "meal") return;

          const parsed = safeParse(
            plannedMealSchema,
            (JSON.parse(message.data) as { meal: unknown }).meal
          );
          if (!parsed.success) return;
          const meal = parsed.data;
          set((state) => ({ meals: [...state.meals, meal] }));
          // The week on the cuisine tab fills in behind the screen, slot by slot.
          usePlannedStore.setState((state) => ({
            planned: [
              ...state.planned.filter(
                (one) =>
                  one.date !== meal.date || one.mealType !== meal.mealType
              ),
              meal,
            ],
          }));
        },
      });
      set((state) => ({ status: state.meals.length > 0 ? "done" : "error" }));
    } catch (error) {
      // The client throws api_error_<status>: 403 is the weekly quota, 422 a week already full.
      const code = error instanceof Error ? error.message : "";
      set((state) => ({
        status:
          state.meals.length > 0
            ? "done"
            : code === "api_error_403"
              ? "quota"
              : code === "api_error_422"
                ? "full"
                : "error",
      }));
    }
  },
  reset: () => set({ status: "idle", meals: [], asked: [] }),
  status: "idle",
}));
