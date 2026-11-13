import { progressSchema, parse } from "@gloups/contracts";
import type { Progress } from "@gloups/contracts";
import { create } from "zustand";

import { apiText } from "@/api/client";

type Status = "idle" | "loading" | "ready" | "error" | "offline";

interface ProgressStore {
  status: Status;
  progress: Progress | null;
  load: () => Promise<void>;
}

/** The raw answer behind the progress on screen: the same text needs no new objects. */
let shownRaw: string | null = null;

export const useProgressStore = create<ProgressStore>((set, get) => ({
  load: async () => {
    // A refresh behind progress already shown stays silent: 'loading' spins the
    // pull-to-refresh, which pushes the whole screen down and back.
    if (get().progress === null) {
      set({ status: "loading" });
    }

    try {
      const raw = await apiText("/progress");

      if (raw === shownRaw && get().progress !== null) {
        if (get().status !== "ready") {
          set({ status: "ready" });
        }

        return;
      }

      const progress = parse(progressSchema, JSON.parse(raw));
      shownRaw = raw;
      set({ progress, status: "ready" });
    } catch (error) {
      // Told apart on purpose: "no network" and "something broke" ask for
      // different things from the person reading the screen.
      set({
        status:
          error instanceof Error && error.message === "network_error"
            ? "offline"
            : "error",
      });
    }
  },
  progress: null,
  status: "idle",
}));

/** Bar heights against the target line, which sits at a fixed height. */
export const barHeights = (
  days: { consumedKcal: number; budgetKcal: number; logged: boolean }[],
  targetHeight: number,
  targetKcal: number
): number[] => {
  if (targetKcal <= 0) {
    return days.map(() => 0);
  }

  const scale = targetHeight / targetKcal;

  return days.map((day) =>
    day.logged ? Math.round(day.consumedKcal * scale) : 0
  );
};
