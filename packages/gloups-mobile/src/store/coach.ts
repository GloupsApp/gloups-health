import {
  coachPlateSchema,
  leverSchema,
  mealSchema,
  safeParse,
  nullable,
  orElse,
  parse,
} from "@gloups/contracts";
import type {
  CoachPlate,
  DaySummary,
  Lever,
  MealType,
} from "@gloups/contracts";
import { create } from "zustand";

import { apiFetch, authHeaders, streamPath } from "@/api/client";
import { streamSse } from "@/api/sse";
import { getHealthBridge } from "@/health/bridge";
import { readPreferences } from "@/health/preferences";
import { forgetMealInHealth, mirrorMealToHealth } from "@/health/sync";
import { t } from "@/i18n";
import { formatKcal } from "@/lib/format";

import { useDayStore } from "./day";

export interface CoachMessage {
  /** Set on stored answers, which is what a plate is noted against. */
  id?: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  /** The meals this turn added to the journal, put right or took out. */
  meals: CoachMeal[];
  /** The portions this answer gave, shown as a card that notes them. */
  plate?: CoachPlate | null;
}

export interface CoachMeal {
  id: string;
  title: string;
  totalKcal: number;
  action: "logged" | "fixed" | "removed";
  /** An addition taken back out of the journal since. */
  undone?: boolean;
}

type Status =
  | "idle"
  | "loading"
  | "ready"
  | "sending"
  | "quota"
  | "error"
  | "offline";

interface CoachStore {
  status: Status;
  messages: CoachMessage[];
  /** The answer as it is being written, before it becomes a message. */
  writing: string;
  /** The tool the coach is at work with, while it answers. */
  step: string | null;
  remaining: number | null;
  /** The week's habit, or the last one chosen; null until one is. */
  lever: Lever | null;
  /** A question that went unanswered, for the composer to give back rather than lose. */
  failed: string | null;
  load: () => Promise<void>;
  ask: (text: string) => Promise<void>;
  /** Ends the conversation and starts a blank one. */
  clear: () => Promise<void>;
  /** Takes a meal the coach added back out of the journal. */
  undo: (mealId: string) => Promise<boolean>;
  /** Notes the plate of an answer in the journal. */
  notePlate: (messageId: string) => Promise<"noted" | "quota" | "error">;
}

interface HistoryResponse {
  messages: {
    id: string;
    role: string;
    content: string;
    createdAt: string;
    meals?: CoachMeal[];
    plate?: unknown;
  }[];
  lever: unknown;
  quota: { remaining: number };
}

interface AskResponse {
  text: string;
  meals: CoachMeal[];
  lever: unknown;
  plate: unknown;
  messageId: string;
  quota: { remaining: number };
}

export const useCoachStore = create<CoachStore>((set, get) => ({
  ask: async (text) => {
    // Show what was typed straight away: waiting on the round trip to echo the
    // question makes the conversation feel broken.
    set((state) => ({
      status: "sending",
      writing: "",
      step: null,
      failed: null,
      messages: [
        ...state.messages,
        {
          role: "user",
          content: text,
          createdAt: new Date().toISOString(),
          meals: [],
        },
      ],
    }));
    // The optimistic question goes again, and its text waits for the composer.
    const unanswered = (status: Status) =>
      set((state) => ({
        status,
        writing: "",
        step: null,
        failed: text,
        messages: state.messages.slice(0, -1),
      }));

    try {
      await streamSse({
        url: streamPath("/coach/messages"),
        body: { text },
        headers: await authHeaders(),
        onMessage: (message) => {
          const payload = JSON.parse(message.data) as Record<string, unknown>;

          // Only the answer being written changes: the thread above keeps its objects.
          if (message.event === "delta") {
            set((state) => ({ writing: state.writing + String(payload.text) }));
            return;
          }

          // What was said on the way to a tool is not part of the answer.
          if (message.event === "reset") {
            set({ writing: "" });
            return;
          }

          if (message.event === "status") {
            set({ step: String(payload.tool) });
            return;
          }

          if (message.event === "done") {
            const answer = payload as Partial<AskResponse>;
            const meals = Array.isArray(answer.meals) ? answer.meals : [];
            void mirrorCoachMeals(meals);
            set((state) => ({
              status: "ready",
              writing: "",
              step: null,
              remaining:
                typeof answer.quota?.remaining === "number"
                  ? answer.quota.remaining
                  : state.remaining,
              lever:
                parse(
                  orElse(nullable(leverSchema), null),
                  answer.lever ?? null
                ) ?? state.lever,
              messages: [
                ...state.messages,
                {
                  role: "assistant",
                  id: answer.messageId,
                  content: String(answer.text ?? ""),
                  createdAt: new Date().toISOString(),
                  meals,
                  plate: parse(
                    orElse(nullable(coachPlateSchema), null),
                    answer.plate ?? null
                  ),
                },
              ],
            }));
            return;
          }

          if (message.event === "error") unanswered("error");
        },
      });
    } catch (error) {
      unanswered(
        error instanceof Error && error.message === "api_error_403"
          ? "quota"
          : "error"
      );
      return;
    }

    // A stream that ends without a done event answered nothing, however it
    // looked on the way.
    if (get().status === "sending") unanswered("error");
  },
  clear: async () => {
    // Emptied here first: a thread that lingers while the request travels
    // reads as a button that did nothing.
    set({ messages: [], writing: "" });
    try {
      await apiFetch("/coach/messages", { method: "DELETE" });
    } catch {
      // The screen is clean either way; the next load would bring it back.
    }
  },
  failed: null,
  lever: null,
  load: async () => {
    // A thread already on screen refreshes behind it: 'loading' would take its chips away and back.
    if (get().status !== "ready") set({ status: "loading" });
    try {
      const payload = await apiFetch<HistoryResponse>("/coach/messages");
      set({
        status: "ready",
        messages: payload.messages.map((message) => ({
          id: message.id,
          plate: parse(
            orElse(nullable(coachPlateSchema), null),
            message.plate ?? null
          ),
          role: message.role === "user" ? "user" : "assistant",
          content: message.content,
          createdAt: message.createdAt,
          meals: message.meals ?? [],
        })),
        remaining: payload.quota.remaining,
        lever: parse(
          orElse(nullable(leverSchema), null),
          payload.lever ?? null
        ),
      });
    } catch (error) {
      set({
        status:
          error instanceof Error && error.message === "network_error"
            ? "offline"
            : "error",
      });
    }
  },
  messages: [],
  notePlate: async (messageId) => {
    let meal: CoachMeal;
    try {
      ({ meal } = await apiFetch<{ meal: CoachMeal }>(
        `/coach/messages/${messageId}/plate`,
        { method: "POST" }
      ));
    } catch (error) {
      return error instanceof Error && error.message === "api_error_403"
        ? "quota"
        : "error";
    }
    void mirrorCoachMeals([meal]);
    set((state) => ({
      messages: state.messages.map((message) =>
        message.id === messageId &&
        message.plate !== undefined &&
        message.plate !== null
          ? {
              ...message,
              meals: [
                ...message.meals.filter((one) => one.id !== meal.id),
                meal,
              ],
              plate: { ...message.plate, mealId: meal.id },
            }
          : message
      ),
    }));
    return "noted";
  },
  remaining: null,
  status: "idle",
  step: null,
  undo: async (mealId) => {
    try {
      await apiFetch(`/meals/${mealId}`, { method: "DELETE" });
    } catch {
      return false;
    }
    useDayStore.getState().invalidate();
    void forgetMealInHealth(getHealthBridge(), mealId);
    set((state) => ({
      messages: state.messages.map((message) =>
        message.meals.some((meal) => meal.id === mealId)
          ? {
              ...message,
              meals: message.meals.map((meal) =>
                meal.id === mealId ? { ...meal, undone: true } : meal
              ),
            }
          : message
      ),
    }));
    return true;
  },
  writing: "",
}));

/**
 * The coach's additions and fixes reach Health like any other meal. Its answer
 * names them without their macros, so each is read back whole.
 */
async function mirrorCoachMeals(meals: CoachMeal[]): Promise<void> {
  if (
    meals.length === 0 ||
    getHealthBridge() === null ||
    !(await readPreferences()).writeMeals
  ) {
    return;
  }
  for (const meal of meals) {
    if (meal.action === "removed") {
      void forgetMealInHealth(getHealthBridge(), meal.id);
      continue;
    }

    try {
      const parsed = safeParse(
        mealSchema,
        await apiFetch<unknown>(`/meals/${meal.id}`)
      );

      if (parsed.success) {
        mirrorMealToHealth(parsed.data);
      }
    } catch {
      // Best effort, like every write to Health.
    }
  }
}

export interface Suggestion {
  label: string;
  /** Set when the chip only starts the sentence and the person finishes it. */
  draft?: string;
}

/**
 * What is worth asking right now: one question about the day, read from it
 * rather than written once, then the ones about the longer run, which is
 * where most of the coaching lies. Figures are the day screen's own, so the
 * question and the answer never disagree.
 */
export function suggestionsFor(
  summary: DaySummary | null,
  now: Date,
  /** Meals usually gone without: a fasted morning is not offered a breakfast. */
  skipped: MealType[] = []
): Suggestion[] {
  const hour = now.getHours() + now.getMinutes() / 60;
  const chips: Suggestion[] = [];

  if (summary !== null) {
    const left = summary.remainingKcal - summary.plannedKcal;
    const off = new Set([...skipped, ...summary.fasted]);

    if (summary.remainingKcal < 0) {
      chips.push({ label: t("planning.coach.suggestions.over") });
    } else if (left < 150) {
      chips.push({ label: t("planning.coach.suggestions.stillHungry") });
    } else if (hour < 10.5 && !off.has("breakfast")) {
      chips.push({
        label: t("planning.coach.suggestions.breakfast", {
          left: formatKcal(left),
        }),
      });
    } else if (hour < 14.5 && !off.has("lunch")) {
      chips.push({
        label: t("planning.coach.suggestions.lunch", {
          left: formatKcal(left),
        }),
      });
    } else if (hour < 17.5) {
      chips.push({ label: t("planning.coach.suggestions.snack") });
    } else {
      chips.push({
        label: t("planning.coach.suggestions.dinner", {
          left: formatKcal(left),
        }),
      });
    }
  }

  chips.push(
    { label: t("planning.coach.suggestions.onTrack") },
    { label: t("planning.coach.suggestions.improve") }
  );
  chips.push(
    {
      draft: t("planning.coach.suggestions.logDraft"),
      label: t("planning.coach.suggestions.log"),
    },
    { label: t("planning.coach.suggestions.lastWeeks") }
  );
  return chips;
}
