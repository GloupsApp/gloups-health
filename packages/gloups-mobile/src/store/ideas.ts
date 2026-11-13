import { mealIdeaSchema, safeParse } from "@gloups/contracts";
import type { MealIdea, MealType } from "@gloups/contracts";
import { create } from "zustand";

import { authHeaders, streamPath } from "@/api/client";
import { streamSse } from "@/api/sse";

type Status = "idle" | "loading" | "ready" | "error" | "quota" | "full";

interface IdeasState {
  ideas: MealIdea[];
  status: Status;
  /** True while the model is still writing the ones after those shown. */
  writing: boolean;
  /** The day and slot the ideas on hand answer. */
  asked: string | null;
  /** Asking again costs a question of the week, so only a refusal or a new slot does. */
  ask: (date: string, mealType: MealType, again?: boolean) => Promise<void>;
  reset: () => void;
}

/** The ask whose stream may still write; a slot asked since owns the list. */
let latestAsk = 0;

export const useIdeasStore = create<IdeasState>((set, get) => ({
  ask: async (date, mealType, again = false) => {
    const key = `${date}:${mealType}`;
    if (!again && get().asked === key && get().ideas.length > 0) return;

    const mine = ++latestAsk;
    const current = () => mine === latestAsk;
    set({ status: "loading", ideas: [], writing: true, asked: key });

    try {
      await streamSse({
        url: streamPath("/ideas"),
        body: { date, mealType },
        headers: await authHeaders(),
        onMessage: (message) => {
          if (!current()) return;
          const payload = JSON.parse(message.data) as Record<string, unknown>;

          if (message.event === "idea") {
            const parsed = safeParse(mealIdeaSchema, payload.idea);
            // The first one landing is what turns a spinner into an answer.
            if (parsed.success) {
              set((state) => ({
                ideas: [...state.ideas, parsed.data],
                status: "ready",
              }));
            }
            return;
          }

          if (message.event === "full") {
            set({ status: "full" });
            return;
          }

          if (message.event === "error") {
            set((state) => ({
              status: state.ideas.length > 0 ? "ready" : "error",
            }));
          }
        },
      });
      if (!current()) return;
      set((state) => ({
        writing: false,
        status:
          state.ideas.length > 0
            ? "ready"
            : state.status === "full"
              ? "full"
              : "error",
      }));
    } catch (error) {
      if (!current()) return;
      // The client throws api_error_<status>; 403 is the weekly quota.
      const exhausted =
        error instanceof Error && error.message === "api_error_403";
      set((state) => ({
        writing: false,
        status:
          state.ideas.length > 0 ? "ready" : exhausted ? "quota" : "error",
      }));
    }
  },
  asked: null,
  ideas: [],
  reset: () => {
    latestAsk += 1;
    set({ ideas: [], status: "idle", writing: false, asked: null });
  },
  status: "idle",
  writing: false,
}));
