import {
  batchRecipeSchema,
  batchSchema,
  parse,
  safeParse,
} from "@gloups/contracts";
import type { Batch, BatchRecipe, BatchRequest } from "@gloups/contracts";
import { create } from "zustand";

import { apiFetch, authHeaders, streamPath } from "@/api/client";
import { streamSse } from "@/api/sse";
import { pause } from "@/lib/pause";

/** recovering: the stream was cut, and the answer the server still writes is awaited. */
type Status = "idle" | "composing" | "recovering" | "ready" | "error" | "quota";

/** How long a cut stream's answer is waited for, and how often it is asked for. */
const RECOVER_MS = 120_000;
const RECOVER_EVERY_MS = 5000;

interface BatchState {
  status: Status;
  /** The dishes as they are written, before the boxes are dealt. */
  recipes: BatchRecipe[];
  /** The proposal on screen, not yet said yes to. */
  draft: Batch | null;
  /** The session said yes to, cooked or still to cook. */
  current: Batch | null;
  /**
   * The session's progress, kept here rather than on the screen: leaving it to
   * check a message must not untick the steps or stop the oven's timer.
   */
  checked: number[];
  /** When each running timer rings, by step index. */
  timers: Record<number, number>;
  /** The shopping is done: the session opens on the cooking. */
  shopped: boolean;
  setShopped: (shopped: boolean) => void;
  toggleStep: (index: number) => void;
  startTimer: (index: number, minutes: number) => void;
  /** The choices the proposal on screen was asked with. */
  request: BatchRequest | null;
  /** True while one dish is being written anew, the others kept. */
  swapping: boolean;
  compose: (request: BatchRequest) => Promise<void>;
  /** Another proposal for the same week and the same boxes. */
  again: () => Promise<void>;
  /** Replaces one dish of the proposal on screen, keeping the others. */
  swap: (index: number) => Promise<void>;
  /** The last proposal not yet said yes to, if the screen has none. */
  loadDraft: () => Promise<void>;
  /** Throws the proposal away and goes back to the choices. */
  discard: () => Promise<void>;
  /** Plans every box and puts the shopping on the list. */
  confirm: () => Promise<Batch | null>;
  loadCurrent: () => Promise<void>;
  /** Takes the uneaten boxes out of the week. */
  cancel: (id: string) => Promise<void>;
  /**
   * Stops waiting for a cut stream's answer, for a screen being left. The
   * server keeps the proposal; loadDraft finds it on the way back.
   */
  stopRecovery: () => void;
}

/** The recovery loop allowed to run: a newer one, or a screen left, ends the one before. */
let recovery = 0;

type Set = (
  partial: Partial<BatchState> | ((state: BatchState) => Partial<BatchState>)
) => void;

/** What a composing stream sends: one dish as it is written, or the plan. */
interface StreamPayload {
  recipe?: unknown;
  batch?: unknown;
}

/**
 * Asks for the proposal a cut stream left behind, every few seconds, until it
 * shows up or the wait runs out.
 */
const recover = async (
  set: Set,
  get: () => BatchState,
  before: string,
  waiting: () => boolean,
  until: number
): Promise<void> => {
  if (Date.now() >= until) {
    if (waiting()) {
      set({ status: get().draft === null ? "error" : "ready" });
    }

    return;
  }

  await pause(RECOVER_EVERY_MS);

  if (!waiting()) {
    return;
  }

  try {
    const answer = await apiFetch<{ batch: unknown }>("/batch/draft");

    if (!waiting()) {
      return;
    }

    const parsed = safeParse(batchSchema, answer.batch);

    // The proposal that was on screen before is not the answer awaited.
    if (parsed.success && JSON.stringify(parsed.data.recipes) !== before) {
      set({ draft: parsed.data, status: "ready" });

      return;
    }
  } catch {
    // Still no network, or still writing: ask again.
  }

  await recover(set, get, before, waiting, until);
};

/**
 * Reads a composing stream to its plan. A stream cut on the way is not a
 * failure yet: the server finishes and keeps the proposal, so it is asked for
 * until it shows up, and the question already paid for is not lost.
 */
const stream = async <Body>(
  set: Set,
  get: () => BatchState,
  path: string,
  body: Body
): Promise<void> => {
  const before = JSON.stringify(get().draft?.recipes ?? null);
  // The server said it could not: no answer is coming to wait for.
  let refused = false;
  set({ recipes: [], status: "composing" });

  try {
    await streamSse({
      body,
      headers: await authHeaders(),
      onMessage: (message) => {
        const payload: StreamPayload = JSON.parse(message.data);

        if (message.event === "recipe") {
          const parsed = safeParse(batchRecipeSchema, payload.recipe);

          if (parsed.success) {
            set((state) => ({ recipes: [...state.recipes, parsed.data] }));
          }

          return;
        }

        if (message.event === "done") {
          const parsed = safeParse(batchSchema, payload.batch);
          set(
            parsed.success
              ? { draft: parsed.data, status: "ready" }
              : { status: "error" }
          );

          return;
        }

        if (message.event === "error") {
          refused = true;
        }
      },
      url: streamPath(path),
    });
  } catch (error) {
    if (error instanceof Error && error.message === "api_error_403") {
      set({ status: "quota" });

      return;
    }
  }

  if (get().status !== "composing") {
    return;
  }

  if (refused) {
    // A proposal already on screen survives a swap that failed.
    set({ status: get().draft === null ? "error" : "ready" });

    return;
  }

  set({ status: "recovering" });
  recovery += 1;
  const mine = recovery;
  const waiting = () => mine === recovery && get().status === "recovering";

  await recover(set, get, before, waiting, Date.now() + RECOVER_MS);
};

/** Another session's ticks mean nothing for this one. */
const withCurrent = (
  state: BatchState,
  current: Batch | null
): Partial<BatchState> => {
  if (JSON.stringify(state.current) === JSON.stringify(current)) {
    return state;
  }

  if (state.current?.id === current?.id) {
    return { current };
  }

  return { checked: [], current, shopped: false, timers: {} };
};

export const useBatchStore = create<BatchState>((set, get) => ({
  again: async () => {
    const { draft } = get();

    // A proposal found again after a restart only knows the slots its boxes fill.
    const request =
      get().request ??
      (draft === null
        ? null
        : {
            cookDate: draft.cookDate,
            inBox: draft.inBox,
            people: draft.people,
            slots: draft.boxes.map(({ date, mealType }) => ({
              date,
              mealType,
            })),
          });

    if (request !== null) {
      await get().compose(request);
    }
  },
  cancel: async (id) => {
    set((state) => ({
      current: state.current?.id === id ? null : state.current,
    }));

    try {
      await apiFetch(`/batch/${id}`, { method: "DELETE" });
    } catch {
      // The next read brings it back, which is the right failure.
    }
  },
  checked: [],
  compose: (request) => {
    set({ request, swapping: false });

    return stream(set, get, "/batch", request);
  },
  confirm: async () => {
    const { draft } = get();

    if (draft === null) {
      return null;
    }

    try {
      const saved = parse(
        batchSchema,
        await apiFetch(`/batch/${draft.id}/confirm`, { method: "POST" })
      );

      set({
        checked: [],
        current: saved,
        draft: null,
        recipes: [],
        shopped: false,
        status: "idle",
        timers: {},
      });

      return saved;
    } catch {
      return null;
    }
  },
  current: null,
  discard: async () => {
    const { draft } = get();
    set({ draft: null, recipes: [], status: "idle" });

    if (draft === null) {
      return;
    }

    try {
      await apiFetch(`/batch/${draft.id}`, { method: "DELETE" });
    } catch {
      // Left on the server, it is offered again for two hours at most.
    }
  },
  draft: null,
  loadCurrent: async () => {
    try {
      const body = await apiFetch<{ batch: unknown }>("/batch/current");

      const current =
        body.batch === null ? null : parse(batchSchema, body.batch);

      set((state) => withCurrent(state, current));
    } catch {
      // The card simply stays as it was.
    }
  },
  loadDraft: async () => {
    if (get().draft !== null || get().status !== "idle") {
      return;
    }

    try {
      const body = await apiFetch<{ batch: unknown }>("/batch/draft");
      const parsed = safeParse(batchSchema, body.batch);

      if (parsed.success && get().status === "idle") {
        set({ draft: parsed.data, status: "ready" });
      }
    } catch {
      // Nothing waiting is the ordinary case.
    }
  },
  recipes: [],
  request: null,
  setShopped: (shopped) => set({ shopped }),
  shopped: false,
  startTimer: (index, minutes) =>
    set((state) => ({
      timers: { ...state.timers, [index]: Date.now() + minutes * 60_000 },
    })),
  status: "idle",
  stopRecovery: () => {
    recovery += 1;
    set((state) =>
      state.status === "recovering"
        ? { status: state.draft === null ? "idle" : "ready" }
        : {}
    );
  },
  swap: async (index) => {
    const { draft } = get();

    if (draft === null) {
      return;
    }

    set({ swapping: true });
    await stream(set, get, `/batch/${draft.id}/swap`, { recipe: index });
  },
  swapping: false,
  timers: {},
  toggleStep: (index) =>
    set((state) => ({
      checked: state.checked.includes(index)
        ? state.checked.filter((one) => one !== index)
        : [...state.checked, index],
    })),
}));
