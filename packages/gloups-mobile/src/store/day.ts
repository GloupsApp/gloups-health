import { daySummarySchema, parse } from "@gloups/contracts";
import type { DaySummary, HungerLevel, MealType } from "@gloups/contracts";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";

import { apiFetch, apiText } from "@/api/client";
import { shareDay } from "@/lib/widget";

type Status = "idle" | "loading" | "ready" | "error";

/** What went wrong, since "impossible de charger" tells nobody anything. */
export type Trouble = "network" | "session" | "server" | "unknown";

export function troubleOf(error: unknown): Trouble {
  const message = error instanceof Error ? error.message : "";

  if (message === "network_error") {
    return "network";
  }
  if (message === "api_error_401" || message === "sign_in_failed") {
    return "session";
  }
  if (/^api_error_5\d\d$/.test(message)) {
    return "server";
  }
  return "unknown";
}

interface DayState {
  /**
   * Kept through a failed read: status 'error' with a summary means the day on
   * screen is the last one known, worth showing with a word that it may be behind.
   */
  summary: DaySummary | null;
  /** The day the summary is of, which is not always today past midnight. */
  date: string | null;
  status: Status;
  trouble: Trouble | null;
  load: (date: string) => Promise<void>;
  /**
   * Discards the reads already on their way: a meal deleted or a fast noted
   * here would otherwise come back with an answer sent before it.
   */
  invalidate: () => void;
  /** A meal of today said to have been skipped, or taken back. */
  setFasted: (mealType: MealType, fasted: boolean) => Promise<void>;
  /** Tonight's answer about the day that is ending. */
  answerHunger: (level: HungerLevel) => Promise<void>;
  /** Closes the notice a fortnight review put on the day. */
  seenAdjustment: () => Promise<void>;
  /** Gives the calories back and closes it too. */
  undoAdjustment: () => Promise<void>;
}

/** Today's last answer, so a cold start draws the day before the network speaks. */
const CACHE_KEY = "gloups.day";

/** Bumped by every load and every local change; only the newest read may write. */
let latestRead = 0;
let generation = 0;

/** The read on its way per day, joined by the screens that ask at the same moment. */
const inFlight = new Map<
  string,
  { generation: number; promise: Promise<void> }
>();

/** The raw answer behind the summary on screen: the same text needs no new objects. */
let shownRaw: string | null = null;

export const useDayStore = create<DayState>((set, get) => ({
  answerHunger: async (level) => {
    get().invalidate();
    // Kept on screen as answered before the request lands: the strip asked a
    // question, and a question that stays after an answer reads as a failure.
    set((state) => ({
      summary:
        state.summary === null
          ? null
          : { ...state.summary, hunger: level, asksHunger: false },
    }));
    try {
      await apiFetch("/days/hunger", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ level }),
      });
    } catch {
      // The next read asks again, which is the right failure.
    }
  },
  date: null,
  invalidate: () => {
    generation += 1;
    shownRaw = null;
  },
  load: (date) => {
    const joined = inFlight.get(date);
    if (joined !== undefined && joined.generation === generation)
      return joined.promise;

    const promise = read(date, set, get).finally(() => {
      if (inFlight.get(date)?.promise === promise) inFlight.delete(date);
    });
    inFlight.set(date, { generation, promise });
    return promise;
  },
  seenAdjustment: async () => {
    get().invalidate();
    // Gone from the screen at once: the notice is not worth a spinner.
    set((state) => ({
      summary:
        state.summary === null ? null : { ...state.summary, adjustment: null },
    }));
    try {
      await apiFetch("/objective/seen", { method: "POST" });
    } catch {
      // It will come back on the next read, which is the right failure.
    }
  },
  setFasted: async (mealType, fasted) => {
    get().invalidate();
    set((state) => ({
      summary:
        state.summary === null
          ? null
          : {
              ...state.summary,
              fasted: fasted
                ? [...state.summary.fasted, mealType]
                : state.summary.fasted.filter((one) => one !== mealType),
            },
    }));
    try {
      await apiFetch(`/days/${todayKey()}/fasted`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mealType, fasted }),
      });
    } catch {
      // The next read of the day says what was actually kept.
    }
  },
  status: "idle",
  summary: null,
  trouble: null,
  undoAdjustment: async () => {
    try {
      await apiFetch("/objective/undo", { method: "POST" });
    } catch {
      return;
    }
    await useDayStore.getState().load(todayKey());
  },
}));

type SetDay = (partial: Partial<DayState>) => void;

async function read(
  date: string,
  set: SetDay,
  get: () => DayState
): Promise<void> {
  const mine = ++latestRead;
  const startedIn = generation;
  const current = () => mine === latestRead && startedIn === generation;

  // A refresh behind a screen already showing this day must not blank it: the
  // spinner replaced the list, and the list came back at the top.
  if (get().date !== date || get().summary === null) {
    shownRaw = null;
    set({ date, status: "loading", summary: null, trouble: null });
    void AsyncStorage.getItem(CACHE_KEY)
      .then((stored) => {
        if (stored === null || !current() || get().summary !== null) {
          return;
        }
        const cached = JSON.parse(stored) as { date: string; raw: string };

        if (cached.date === date) {
          set({
            summary: parse(daySummarySchema, JSON.parse(cached.raw)),
            status: "ready",
          });
        }
      })
      .catch(() => {});
  }

  try {
    const raw = await apiText(`/days/${date}`);

    if (!current()) {
      return;
    }
    if (raw === shownRaw && get().date === date && get().summary !== null) {
      if (get().status !== "ready") {
        set({ status: "ready", trouble: null });
      }
      return;
    }

    const summary = parse(daySummarySchema, JSON.parse(raw));
    shownRaw = raw;
    set({ date, status: "ready", summary, trouble: null });

    if (date === todayKey()) {
      shareDay(summary, date);
      void AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ date, raw })).catch(
        () => {}
      );
    }
  } catch (error) {
    if (current()) {
      set({ status: "error", trouble: troubleOf(error) });
    }
  }
}

export function todayKey(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${now.getFullYear()}-${month}-${day}`;
}
