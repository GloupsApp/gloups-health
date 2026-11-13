import {
  favoriteSchema,
  formatPortion,
  mealTypeForHour,
  list,
  parse,
} from "@gloups/contracts";
import type { Favorite } from "@gloups/contracts";
import { create } from "zustand";

import { apiFetch } from "@/api/client";
import { currentLanguage, t } from "@/i18n";

import { sendOrQueue } from "./analysis";
import type { LogResult } from "./analysis";

/**
 * What this person logs again and again, pinned or simply repeated. Two lists
 * for one intention was one too many: the star only decides the order.
 */
export interface Habit {
  id: string;
  favorite: boolean;
  title: string;
  totalKcal: number;
  detail: string;
}

interface FrequentMeal {
  id: string;
  title: string;
  totalKcal: number;
  times: number;
}

interface HabitsStore {
  habits: Habit[];
  /** The one being logged, so the row it was tapped on can say so. */
  logging: string | null;
  load: () => Promise<void>;
  /**
   * Repeats it onto now. No model, no quota, one tap. Offline, it waits in the
   * queue like a photo would; 'error' is for the screen to say it did not go.
   */
  log: (id: string) => Promise<LogResult>;
}

const key = (title: string) =>
  title.toLowerCase().replaceAll(/[^a-z0-9]+/g, "");

export const useHabitsStore = create<HabitsStore>((set, get) => {
  let pinned: Favorite[] = [];

  return {
    habits: [],
    load: async () => {
      try {
        const [favorites, frequent] = await Promise.all([
          apiFetch<unknown[]>("/favorites"),
          apiFetch<FrequentMeal[]>("/meals/frequent"),
        ]);

        // Meals and foods both: starring a square of chocolate and not finding
        // it where meals are repeated is a star that did nothing. A food logs
        // as the one-line meal it is.
        pinned = parse(list(favoriteSchema), favorites);

        const habits: Habit[] = pinned.map((favorite) => ({
          id: favorite.id,
          favorite: true,
          title: favorite.title,
          totalKcal: favorite.totalKcal,
          detail:
            favorite.kind === "food"
              ? formatPortion(
                  favorite.items[0]?.quantity ?? 1,
                  favorite.items[0]?.unit ?? "portion",
                  favorite.items[0]?.grams ?? null,
                  currentLanguage()
                )
              : favorite.items.length === 1
                ? t("home.habits.foodsOne", { n: favorite.items.length })
                : t("home.habits.foodsMany", { n: favorite.items.length }),
        }));

        const seen = new Set(habits.map((habit) => key(habit.title)));
        for (const meal of frequent) {
          if (seen.has(key(meal.title))) continue;
          habits.push({
            id: meal.id,
            favorite: false,
            title: meal.title,
            totalKcal: meal.totalKcal,
            detail: t("home.habits.times", { count: meal.times }),
          });
        }

        set({ habits });
      } catch {
        // A missing list is not worth a message: the rest of the screen works.
      }
    },
    log: async (id) => {
      const habit = get().habits.find((candidate) => candidate.id === id);
      const favorite = pinned.find((candidate) => candidate.id === id);
      if (habit === undefined || (habit.favorite && favorite === undefined))
        return { status: "error" };

      set({ logging: id });
      const now = new Date();
      try {
        // The moment is read now: a repeat replayed later must not land in the dinner.
        if (!habit.favorite) {
          return await sendOrQueue(`/meals/${id}/repeat`, {
            mealType: mealTypeForHour(now.getHours()),
          });
        }

        const result = await sendOrQueue("/meals", {
          title: favorite!.title,
          items: favorite!.items,
          eatenAt: now.toISOString(),
        });
        if (result.status === "logged") {
          void apiFetch<unknown>(`/favorites/${id}/used`, {
            method: "POST",
          }).catch(() => undefined);
        }
        return result;
      } finally {
        set({ logging: null });
      }
    },
    logging: null,
  };
});
