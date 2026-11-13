import { daySummarySchema, parse } from "@gloups/contracts";
import type { DaySummary, HungerLevel, MealType } from "@gloups/contracts";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";

import { apiFetch, apiText } from "@/api/client";
import { shareDay } from "@/lib/widget";

type Status = "idle" | "loading" | "ready" | "error";

/** What went wrong, since "impossible de charger" tells nobody anything. */
export type Trouble = "network" | "session" | "server" | "unknown";

export const troubleOf = (cause: unknown): Trouble => {
  const message = cause instanceof Error ? cause.message : "";

  if (message === "network_error") {
    return "network";
  }

  if (message === "api_error_401" || message === "sign_in_failed") {
    return "session";
  }

  if (/^api_error_5\d\d$/u.test(message)) {
    return "server";
  }

  return "unknown";
};

export const todayKey = (now: Date = new Date()): string => {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${now.getFullYear()}-${month}-${day}`;
};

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

type SetDay = (partial: Partial<DayState>) => void;

/** Today's last answer drawn from the phone, unless a fresher one got there first. */
const drawCached = async (
  date: string,
  set: SetDay,
  get: () => DayState,
  current: () => boolean
): Promise<void> => {
  try {
    const stored = await AsyncStorage.getItem(CACHE_KEY);

    if (stored === null || !current() || get().summary !== null) {
      return;
    }

    const cached: { date: string; raw: string } = JSON.parse(stored);

    if (cached.date === date) {
      set({
        status: "ready",
        summary: parse(daySummarySchema, JSON.parse(cached.raw)),
      });
    }
  } catch {
    // No cache, or one past reading: the network answer is on its way.
  }
};

const read = async (
  date: string,
  set: SetDay,
  get: () => DayState
): Promise<void> => {
  latestRead += 1;
  const mine = latestRead;
  const startedIn = generation;
  const current = () => mine === latestRead && startedIn === generation;

  // A refresh behind a screen already showing this day must not blank it: the
  // spinner replaced the list, and the list came back at the top.
  if (get().date !== date || get().summary === null) {
    shownRaw = null;
    set({ date, status: "loading", summary: null, trouble: null });
    void drawCached(date, set, get, current);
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
        () => {
          // The cache only spares a blank cold start; the next read writes it.
        }
      );
    }
  } catch (error) {
    if (current()) {
      set({ status: "error", trouble: troubleOf(error) });
    }
  }
};

export const useDayStore = create<DayState>((set, get) => ({
  answerHunger: async (level) => {
    get().invalidate();
    // Kept on screen as answered before the request lands: the strip asked a
    // question, and a question that stays after an answer reads as a failure.
    set((state) => ({
      summary:
        state.summary === null
          ? null
          : { ...state.summary, asksHunger: false, hunger: level },
    }));

    try {
      await apiFetch("/days/hunger", {
        body: JSON.stringify({ level }),
        headers: { "content-type": "application/json" },
        method: "POST",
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

    if (joined !== undefined && joined.generation === generation) {
      return joined.promise;
    }

    const promise = read(date, set, get).finally(() => {
      if (inFlight.get(date)?.promise === promise) {
        inFlight.delete(date);
      }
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
        body: JSON.stringify({ fasted, mealType }),
        headers: { "content-type": "application/json" },
        method: "POST",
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
