import { mealSchema, parse } from "@gloups/contracts";
import type { Meal } from "@gloups/contracts";
import { create } from "zustand";

import { apiFetch } from "@/api/client";
import { t as translate } from "@/i18n";
import { sorted } from "@/lib/sorted";

import { todayKey } from "./day";

type Status = "idle" | "loading" | "ready" | "error" | "offline";

interface HistoryStore {
  status: Status;
  meals: Meal[];
  /** What each day's objective was, so a total can be read against something. */
  objectives: Record<string, number>;
  query: string;
  nextBefore: string | null;
  loadingMore: boolean;
  /** A new query starts from an empty list; the same one refreshes behind the list on screen. */
  load: (query?: string) => Promise<void>;
  loadMore: () => Promise<void>;
  /** Puts an edited meal back in place, if the list holds it. */
  put: (meal: Meal) => void;
}

interface Page {
  meals: unknown[];
  nextBefore: string | null;
  objectives: Record<string, number>;
}

const failure = (cause: unknown): Status =>
  cause instanceof Error && cause.message === "network_error"
    ? "offline"
    : "error";

const PAGE = 30;

const pagePath = (query: string, before: string | null): string => {
  const search =
    query.trim().length >= 2 ? `&q=${encodeURIComponent(query.trim())}` : "";

  const from = before === null ? "" : `&before=${encodeURIComponent(before)}`;

  return `/days?limit=${PAGE}${from}${search}`;
};

const mealList = () =>
  create<HistoryStore>((set, get) => {
    // Only the newest load may write, and a page asked for an older list never
    // lands on a newer one: typing fast would mix two searches.
    let latest = 0;

    return {
      load: async (query = "") => {
        latest += 1;
        const mine = latest;

        if (query !== get().query || get().meals.length === 0) {
          set({
            loadingMore: false,
            meals: [],
            nextBefore: null,
            query,
            status: "loading",
          });
        } else {
          set({ loadingMore: false });
        }

        try {
          const page = await apiFetch<Page>(pagePath(query, null));

          if (mine !== latest) {
            return;
          }

          const meals = page.meals.map((meal) => parse(mealSchema, meal));
          const state = get();

          // The same page keeps the same objects: a refresh must not redraw every row of the journal.
          if (
            state.status === "ready" &&
            state.nextBefore === page.nextBefore &&
            JSON.stringify(state.meals) === JSON.stringify(meals) &&
            JSON.stringify(state.objectives) === JSON.stringify(page.objectives)
          ) {
            return;
          }

          set({
            meals,
            nextBefore: page.nextBefore,
            objectives: page.objectives,
            status: "ready",
          });
        } catch (error) {
          if (mine === latest) {
            set({ status: failure(error) });
          }
        }
      },
      loadMore: async () => {
        const { nextBefore, loadingMore, query } = get();

        // Nothing left, or a page already on its way: asking twice duplicates rows.
        if (nextBefore === null || loadingMore) {
          return;
        }

        const mine = latest;
        set({ loadingMore: true });

        try {
          const page = await apiFetch<Page>(pagePath(query, nextBefore));

          if (mine !== latest) {
            return;
          }

          const meals = page.meals.map((meal) => parse(mealSchema, meal));
          set((state) => ({
            loadingMore: false,
            meals: [...state.meals, ...meals],
            nextBefore: page.nextBefore,
            objectives: { ...state.objectives, ...page.objectives },
          }));
        } catch {
          if (mine === latest) {
            set({ loadingMore: false });
          }
        }
      },
      loadingMore: false,
      meals: [],
      nextBefore: null,
      objectives: {},
      put: (meal) => {
        const { meals } = get();

        if (!meals.some((one) => one.id === meal.id)) {
          return;
        }

        // Latest first, as the server sends it: an hour moved can change the order.
        set({
          meals: sorted(
            meals.map((one) => (one.id === meal.id ? meal : one)),
            (left, right) => right.eatenAt.getTime() - left.eatenAt.getTime()
          ),
        });
      },
      query: "",
      status: "idle",
    };
  });

/** The journal under today, page after page. */
export const useHistoryStore = mealList();

/** The search of the journal, apart from it: searching must leave Today's days alone. */
export const useMealSearchStore = mealList();

export interface DayGroup {
  date: string;
  label: string;
  totalKcal: number;
  meals: Meal[];
}

const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const;

const labelFor = (date: string, now: Date, t: typeof translate): string => {
  if (date === todayKey(now)) {
    return t("logging.history.today");
  }

  if (date === todayKey(new Date(now.getTime() - 86_400_000))) {
    return t("logging.history.yesterday");
  }

  const parsed = new Date(`${date}T12:00:00`);

  return t("logging.history.day", {
    day: parsed.getDate(),
    month: t(`logging.history.months.${MONTHS[parsed.getMonth()]}`),
    weekday: t(`logging.history.weekdays.${WEEKDAYS[parsed.getDay()]}`),
  });
};

/** Grouped by day so the history reads as a journal rather than a flat list. */
/** `t` is passed by screens so a change of language regroups with the new words. */
export const groupByDay = (
  meals: Meal[],
  now: Date = new Date(),
  t: typeof translate = translate
): DayGroup[] => {
  const groups = new Map<string, Meal[]>();

  for (const meal of meals) {
    const key = todayKey(meal.eatenAt);
    const day = groups.get(key);

    if (day === undefined) {
      groups.set(key, [meal]);
    } else {
      day.push(meal);
    }
  }

  return [...groups.entries()].map(([date, dayMeals]) => ({
    date,
    label: labelFor(date, now, t),
    meals: dayMeals,
    totalKcal: dayMeals.reduce((total, meal) => total + meal.totalKcal, 0),
  }));
};
