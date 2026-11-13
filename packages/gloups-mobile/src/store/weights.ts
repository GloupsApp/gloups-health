import { weightHistorySchema, parse } from "@gloups/contracts";
import type { WeightEntry } from "@gloups/contracts";
import { create } from "zustand";

import { apiFetch } from "@/api/client";
import { sorted } from "@/lib/sorted";
import { useMeStore } from "@/store/me";
import { useProgressStore } from "@/store/progress";

/** What a scale can plausibly read; the server accepts a wider range. */
export const KG_RANGE = { max: 350, min: 25 };

const json = { "content-type": "application/json" };

interface WeightsStore {
  /** Newest first. */
  weights: WeightEntry[];
  load: () => Promise<void>;
  /** False when the server refused it; the old figure is back. */
  correct: (id: string, kg: number) => Promise<boolean>;
  /** Gone from the list at once; false when the server kept it. */
  remove: (weight: WeightEntry) => Promise<boolean>;
  /** Writes a removed weigh-in back at its own instant. */
  restore: (weight: WeightEntry) => Promise<boolean>;
}

export const useWeightsStore = create<WeightsStore>((set, get) => ({
  correct: async (id, kg) => {
    const before = get().weights.find((weight) => weight.id === id);

    if (before === undefined) {
      return false;
    }

    set({
      weights: get().weights.map((weight) =>
        weight.id === id ? { ...weight, kg } : weight
      ),
    });

    try {
      await apiFetch(`/health/weight/${id}`, {
        body: JSON.stringify({ kg }),
        headers: json,
        method: "PATCH",
      });
    } catch {
      set({
        weights: get().weights.map((weight) =>
          weight.id === id ? before : weight
        ),
      });

      return false;
    }

    void useProgressStore.getState().load();
    // The profile weight follows the latest reading, server side.
    void useMeStore.getState().load();

    return true;
  },

  load: async () => {
    try {
      const payload = await apiFetch<unknown>("/health/weight?days=365");
      const { weights } = parse(weightHistorySchema, payload);

      // The same readings keep the same array, so the rows drawn from it stay still.
      if (JSON.stringify(weights) !== JSON.stringify(get().weights)) {
        set({ weights });
      }
    } catch {
      // The list is a convenience: the trend and the chart come from /progress.
    }
  },

  remove: async (weight) => {
    set({ weights: get().weights.filter((kept) => kept.id !== weight.id) });

    try {
      await apiFetch(`/health/weight/${weight.id}`, { method: "DELETE" });
    } catch {
      void get().load();

      return false;
    }

    void useProgressStore.getState().load();
    void useMeStore.getState().load();

    return true;
  },

  restore: async (weight) => {
    set({
      weights: sorted([...get().weights, weight], (a, b) =>
        b.measuredAt.localeCompare(a.measuredAt)
      ),
    });

    try {
      await apiFetch("/health/weight", {
        body: JSON.stringify({ kg: weight.kg, measuredAt: weight.measuredAt }),
        headers: json,
        method: "POST",
      });
    } catch {
      void get().load();

      return false;
    }

    // The server gives the entry a new id.
    void get().load();
    void useProgressStore.getState().load();
    void useMeStore.getState().load();

    return true;
  },

  weights: [],
}));
