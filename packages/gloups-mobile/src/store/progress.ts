import { create } from 'zustand';
import { progressSchema, type Progress, parse } from '@gloups/contracts';
import { apiFetch } from '@/api/client';

type Status = 'idle' | 'loading' | 'ready' | 'error' | 'offline';

interface ProgressStore {
  status: Status;
  progress: Progress | null;
  load: () => Promise<void>;
}

export const useProgressStore = create<ProgressStore>((set) => ({
  status: 'idle',
  progress: null,

  load: async () => {
    set({ status: 'loading' });
    try {
      const payload = await apiFetch<unknown>('/progress');
      set({ status: 'ready', progress: parse(progressSchema, payload) });
    } catch (error) {
      // Told apart on purpose: "no network" and "something broke" ask for
      // different things from the person reading the screen.
      set({
        status:
          error instanceof Error && error.message === 'network_error' ? 'offline' : 'error',
      });
    }
  },
}));

/** Bar heights against the target line, which sits at a fixed height. */
export function barHeights(
  days: { consumedKcal: number; budgetKcal: number; logged: boolean }[],
  targetHeight: number,
  targetKcal: number,
): number[] {
  if (targetKcal <= 0) return days.map(() => 0);
  const scale = targetHeight / targetKcal;
  return days.map((day) => (day.logged ? Math.round(day.consumedKcal * scale) : 0));
}
