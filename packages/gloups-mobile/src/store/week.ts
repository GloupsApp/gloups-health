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

/** Why no meal came, read from the client's api_error_<status>. */
const refusal = (code: string): Status => {
  if (code === "api_error_403") {
    return "quota";
  }

  return code === "api_error_422" ? "full" : "error";
};

export const useWeekStore = create<WeekState>((set) => ({
  asked: [],
  meals: [],
  prepare: async (slots) => {
    set({ asked: slots, meals: [], status: "writing" });

    try {
      await streamSse({
        body: { slots },
        headers: await authHeaders(),
        onMessage: (message) => {
          if (message.event === "error") {
            set((state) => ({
              status: state.meals.length > 0 ? "done" : "error",
            }));

            return;
          }

          if (message.event !== "meal") {
            return;
          }

          const payload: { meal?: unknown } = JSON.parse(message.data);
          const parsed = safeParse(plannedMealSchema, payload.meal);

          if (!parsed.success) {
            return;
          }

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
        url: streamPath("/week"),
      });
      set((state) => ({ status: state.meals.length > 0 ? "done" : "error" }));
    } catch (error) {
      // The client throws api_error_<status>: 403 is the weekly quota, 422 a week already full.
      const code = error instanceof Error ? error.message : "";
      set((state) => ({
        status: state.meals.length > 0 ? "done" : refusal(code),
      }));
    }
  },
  reset: () => set({ asked: [], meals: [], status: "idle" }),
  status: "idle",
}));
