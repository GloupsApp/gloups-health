import {
  estimationItemSchema,
  mealSchema,
  mealTipSchema,
  parse,
  safeParse,
  list,
} from "@gloups/contracts";
import type {
  EstimationItem,
  FavoriteLine,
  MealType,
  Meal,
  MealTip,
  ScaleSize,
} from "@gloups/contracts";
import { create } from "zustand";
import type { StoreApi } from "zustand";

import {
  apiFetch,
  streamPath,
  ensureSession,
  languageHeaders,
  newRequestId,
  sessionRefused,
} from "@/api/client";
import {
  addMealItems,
  removeMealItem,
  resizeMealItem,
  confirmCooking,
  rescaleMeal,
  setMealMoment,
  setMealTime,
  confirmMealItem,
  swapMealItem,
} from "@/api/meals";
import { streamSse } from "@/api/sse";
import { mirrorMealToHealth } from "@/health/sync";
import { enqueue, flush, forget, makeEntry, pending } from "@/queue/pending";
import type { DroppedEntry } from "@/queue/pending";
import { asyncStorageQueue, keepPhoto, readPhoto } from "@/queue/store";

import { useHistoryStore } from "./history";
import { useMeStore } from "./me";

export type AnalysisPhase =
  | "idle"
  | "analysing"
  | "done"
  | "correcting"
  | "quota"
  | "unavailable"
  | "queued"
  | "unreadable"
  | "nofood"
  | "error";

export interface QuotaState {
  /** Null on the paid tier: nothing to count down. */
  remaining: number | null;
  limit: number | null;
}

/** What became of a meal sent now, or kept to be sent once the network is back. */
export type LogResult =
  | { status: "logged"; meal: Meal }
  | { status: "queued" }
  | { status: "error" };

interface AnalysisStore {
  phase: AnalysisPhase;
  meal: Meal | null;
  /** Set when what was just logged joined a meal that was already open. */
  quota: QuotaState | null;
  resetsAt: string | null;
  /** Foods recognised so far, filled in while the photo is being read. */
  streamedItems: EstimationItem[];
  /** The shot being analysed, kept so the wait can happen on top of it. */
  photo: string | null;
  /** Ways to lighten the meal just scanned; empty until, and unless, any are worth it. */
  tips: MealTip[];
  applyTip: (tip: MealTip) => Promise<void>;
  /** `eatenAt` files the meal on a past day; without it the meal is eaten now. */
  analyseText: (
    text: string,
    source: "text" | "voice",
    eatenAt?: Date
  ) => Promise<void>;
  analysePhoto: (
    base64: string,
    note?: string,
    depth?: { distanceCm: number; frameWidthCm: number },
    eatenAt?: Date
  ) => Promise<void>;
  /** Sends the last text or photo again, under the same name, after an error. */
  retry: () => Promise<void>;
  startCorrection: () => void;
  correct: (text: string) => Promise<void>;
  swapItem: (itemId: string, name: string) => Promise<void>;
  /** Vouches for a line the model could not name, so its calories count. */
  confirmItem: (itemId: string) => Promise<void>;
  resizeItem: (
    itemId: string,
    quantity: number,
    unit?: string
  ) => Promise<void>;
  setTime: (eatenAt: Date) => Promise<void>;
  /** Files the meal under another moment; the hour follows it. */
  setMoment: (mealType: MealType) => Promise<void>;
  /** Says the reference the photo used was smaller or larger than assumed. */
  rescale: (size: ScaleSize) => Promise<void>;
  /** Confirms or denies the cooking fat the estimate assumed. */
  answerCooking: (fat: boolean) => Promise<void>;
  addItems: (
    input: { text: string } | { items: FavoriteLine[] }
  ) => Promise<boolean>;
  removeItem: (itemId: string) => Promise<void>;
  /** Replays what could not be sent; returns how many landed. */
  flushQueue: () => Promise<number>;
  /** How many entries are waiting, read from the queue rather than guessed. */
  countPending: () => Promise<void>;
  /** Throws one away: an entry nobody wants sent any more. */
  forgetPending: () => Promise<void>;
  pendingCount: number;
  /** Waiting meals the queue had to give up on, refused or a week old, until the person has seen them. */
  dropped: DroppedEntry[];
  dismissDropped: () => void;
  reset: () => void;
}

interface AnalysisResponse {
  meal: unknown;
  quota: QuotaState;
  cached: boolean;
}

/** The replay in progress, so a second caller joins it rather than doubling it. */
let flushInFlight: Promise<number> | null = null;

/**
 * Bumped by every analysis and by reset: a stream still running for a screen
 * that was closed, or for a photo since replaced, no longer writes here.
 */
let run = 0;

/** Cuts the stream of the analysis in progress. */
let abortStream: (() => void) | null = null;

type Attempt =
  | {
      kind: "text";
      requestId: string;
      text: string;
      source: "text" | "voice";
      eatenAt?: Date;
    }
  | {
      kind: "photo";
      requestId: string;
      base64: string;
      note?: string;
      depth?: { distanceCm: number; frameWidthCm: number };
      eatenAt?: Date;
    };

/** The last thing analysed, kept for retry: an error must not cost a new photo. */
let lastAttempt: Attempt | null = null;

const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : "";

const wrapsMeal = <Answer>(
  answer: Answer
): answer is Answer & { meal: unknown } =>
  typeof answer === "object" && answer !== null && "meal" in answer;

/** The meal in a server answer: some endpoints wrap it, some send it bare. */
const mealIn = <Answer>(answer: Answer): Meal | null => {
  const wrapped = wrapsMeal(answer) ? answer.meal : undefined;
  const parsed = safeParse(mealSchema, wrapped ?? answer);

  return parsed.success ? parsed.data : null;
};

type AnalysisApi = StoreApi<AnalysisStore>;

type SetAnalysis = (partial: Partial<AnalysisStore>) => void;

const queue = async (
  store: AnalysisApi,
  entry: ReturnType<typeof makeEntry>
): Promise<void> => {
  store.setState({
    pendingCount: await enqueue(asyncStorageQueue, entry),
  });
};

/** No one answered, or the server is out of service and says so: either way the meal can wait. */
const LATER = new Set([
  "network_error",
  "api_error_502",
  "api_error_503",
  "api_error_504",
]);

/** Health hears of every change made to the meal on screen. */
const kept = (meal: Meal): Meal => {
  mirrorMealToHealth(meal);

  return meal;
};

/** Writes only while the analysis that asked is still the one on screen. */
const writerFor =
  (store: AnalysisApi, mine: number): SetAnalysis =>
  (partial) => {
    if (mine === run) {
      store.setState(partial);
    }
  };

/** Asks for the tips of a meal and shows them while that meal is still on screen. */
const loadTips = async (store: AnalysisApi, mealId: string): Promise<void> => {
  try {
    const answer = await apiFetch<{ tips: unknown[] }>(
      `/meals/${mealId}/tips`,
      { method: "POST" }
    );

    if (store.getState().meal?.id !== mealId) {
      return;
    }

    const tips = safeParse(list(mealTipSchema), answer.tips);

    if (tips.success) {
      store.setState({ tips: tips.data });
    }
  } catch {
    // Most answers are empty, and a failure just means nothing to propose.
  }
};

/** The plate is on screen; the tips are asked then, so the wait hides behind it. */
const landed = (
  store: AnalysisApi,
  set: SetAnalysis,
  meal: Meal,
  quota: QuotaState
): void => {
  set({ meal, phase: "done", quota });
  mirrorMealToHealth(meal);
  void loadTips(store, meal.id);
  // The analyses left are read from the profile everywhere else (camera, settings).
  void useMeStore.getState().load();
};

const sendText = async (
  store: AnalysisApi,
  attempt: Extract<Attempt, { kind: "text" }>
): Promise<void> => {
  abortStream?.();
  run += 1;
  const mine = run;
  const set = writerFor(store, mine);

  set({
    meal: null,
    phase: "analysing",
    photo: null,
    streamedItems: [],
    tips: [],
  });

  try {
    const payload = await apiFetch<AnalysisResponse>("/analysis/text", {
      body: JSON.stringify({
        eatenAt: (attempt.eatenAt ?? new Date()).toISOString(),
        requestId: attempt.requestId,
        source: attempt.source,
        text: attempt.text,
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    const meal = mealIn(payload);

    if (meal === null) {
      set({ phase: "error" });
    } else {
      landed(store, set, meal, payload.quota);
    }
  } catch (error) {
    const message = messageOf(error);

    if (message === "api_error_403") {
      set({ phase: "quota" });
    }
    // The model itself is out of reach: queueing would just fail again.
    else if (message === "api_error_503") {
      set({ phase: "unavailable" });
    }
    // The sentence had no food in it: nothing to queue, nothing spent.
    else if (message === "api_error_400") {
      set({ phase: "nofood" });
    }
    // Only a network that answered nothing is worth keeping for later, under
    // the same name, since the server may have logged it before the answer was lost.
    // A past day is not queued: the queue replays at the hour the entry was made.
    else if (message !== "network_error" || attempt.eatenAt !== undefined) {
      set({ phase: "error" });
    } else {
      await queue(
        store,
        makeEntry("text", attempt.text, new Date(), { id: attempt.requestId })
      );
      set({ phase: "queued" });
    }
  }
};

/** What the photo stream sends: a food it recognised, the plate, or a refusal. */
interface StreamPayload {
  item?: unknown;
  meal?: unknown;
  quota: QuotaState;
  code?: string;
}

const sendPhoto = async (
  store: AnalysisApi,
  attempt: Extract<Attempt, { kind: "photo" }>
): Promise<void> => {
  abortStream?.();
  run += 1;
  const mine = run;
  const set = writerFor(store, mine);

  set({
    meal: null,
    phase: "analysing",
    photo: attempt.base64,
    streamedItems: [],
    tips: [],
  });

  // Whether this run heard the end, plate or refusal: anything short of that
  // is kept for the replay, even once the screen is gone.
  let finished = false;

  const signal = {
    aborted: false,
    onAbort: (cancel: () => void) => {
      abortStream = () => {
        signal.aborted = true;
        cancel();
      };
    },
  };

  const onMessage: Parameters<typeof streamSse>[0]["onMessage"] = (message) => {
    const payload: StreamPayload = JSON.parse(message.data);

    if (message.event === "item") {
      const parsed = safeParse(estimationItemSchema, payload.item);

      if (parsed.success && mine === run) {
        store.setState((state) => ({
          streamedItems: [...state.streamedItems, parsed.data],
        }));
      }

      return;
    }

    if (message.event === "done") {
      const meal = mealIn(payload);

      if (meal === null) {
        return;
      }

      finished = true;

      if (mine === run) {
        landed(store, set, meal, payload.quota);
      } else {
        mirrorMealToHealth(meal);
      }

      return;
    }

    if (message.event === "error") {
      finished = true;

      if (payload.code === "quota_exhausted") {
        set({ phase: "quota" });
      } else if (payload.code === "no_food") {
        set({ phase: "nofood" });
      } else {
        set({ phase: "unreadable" });
      }
    }
  };

  let failure = "";

  try {
    const token = await ensureSession();

    try {
      await streamSse({
        body: {
          depth: attempt.depth,
          eatenAt: (attempt.eatenAt ?? new Date()).toISOString(),
          image: attempt.base64,
          mediaType: "image/jpeg",
          note: attempt.note,
          requestId: attempt.requestId,
        },
        headers: { authorization: `Bearer ${token}`, ...languageHeaders() },
        onMessage,
        signal,
        url: streamPath("/analysis/photo"),
      });
    } catch (error) {
      // Refused before anything streamed: the session ended, and this phone is signed out.
      if (messageOf(error) === "api_error_401") {
        throw await sessionRefused(token);
      }

      throw error;
    }
  } catch (error) {
    failure = messageOf(error);
  }

  if (mine === run) {
    abortStream = null;
  }

  if (finished) {
    return;
  }

  // A refusal from the server would fail again just the same on the next attempt.
  if (
    (failure !== "" && failure !== "network_error") ||
    attempt.eatenAt !== undefined
  ) {
    set({ phase: failure === "api_error_403" ? "quota" : "error" });

    return;
  }

  // No answer, or a stream that ended without its last word: the server often
  // finished anyway, so the replay keeps the same name and gets that meal
  // back instead of a twin.
  try {
    await queue(
      store,
      makeEntry(
        "photo",
        await keepPhoto(attempt.requestId, attempt.base64),
        new Date(),
        {
          depth: attempt.depth,
          id: attempt.requestId,
          note: attempt.note,
        }
      )
    );
    set({ phase: "queued" });
  } catch {
    set({ phase: "error" });
  }
};

/** Sends a body the server reads as JSON. */
const postJson = <Body>(path: string, body: Body) =>
  apiFetch<unknown>(path, {
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
    method: "POST",
  });

export const useAnalysisStore = create<AnalysisStore>((set, get, store) => ({
  addItems: async (input) => {
    const current = get().meal;

    if (!current) {
      return false;
    }

    try {
      const { meal, quota } = await addMealItems(current.id, input);
      set({ meal: kept(meal), quota });

      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "";

      if (message === "api_error_403") {
        set({ phase: "quota" });
      }

      return false;
    }
  },
  analysePhoto: (base64, note, depth, eatenAt) => {
    lastAttempt = {
      base64,
      depth,
      eatenAt,
      kind: "photo",
      note,
      requestId: newRequestId(),
    };

    return sendPhoto(store, lastAttempt);
  },
  analyseText: (text, source, eatenAt) => {
    lastAttempt = {
      eatenAt,
      kind: "text",
      requestId: newRequestId(),
      source,
      text,
    };

    return sendText(store, lastAttempt);
  },
  answerCooking: async (fat) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    try {
      set({ meal: kept(await confirmCooking(current.id, fat)) });
    } catch {
      // The question stays asked.
    }
  },
  applyTip: async (tip) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    // Gone at once, with any other proposal on the same line: it would no longer hold.
    set((state) => ({
      tips: state.tips.filter(
        (other) => other.action.itemId !== tip.action.itemId
      ),
    }));

    try {
      const updated = await apiFetch<unknown>(
        `/meals/${current.id}/tips/apply`,
        {
          body: JSON.stringify(tip.action),
          headers: { "content-type": "application/json" },
          method: "POST",
        }
      );

      set({ meal: kept(parse(mealSchema, updated)) });
    } catch {
      // The meal stays as it was; the proposal is not offered twice.
    }
  },
  confirmItem: async (itemId) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    try {
      set({ meal: kept(await confirmMealItem(current.id, itemId)) });
    } catch {
      // The line stays uncounted; the chip stays offered.
    }
  },
  correct: async (text) => {
    const current = useAnalysisStore.getState().meal;

    if (!current) {
      return;
    }

    set({ phase: "analysing", streamedItems: [] });

    try {
      const payload = await apiFetch<{ meal: unknown; quota: QuotaState }>(
        `/meals/${current.id}/correct`,
        {
          body: JSON.stringify({ text }),
          headers: { "content-type": "application/json" },
          method: "POST",
        }
      );

      set({
        meal: kept(parse(mealSchema, payload.meal)),
        phase: "done",
        quota: payload.quota,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      set(
        message === "api_error_403" ? { phase: "quota" } : { phase: "error" }
      );
    }
  },
  countPending: async () => {
    set({ pendingCount: await pending(asyncStorageQueue) });
  },
  dismissDropped: () => set({ dropped: [] }),
  dropped: [],
  flushQueue: async () => {
    // The home screen flushes as it mounts and the waiting banner has a button
    // of its own. Two runs would both send every entry, and a replayed photo
    // costs a full analysis.
    if (flushInFlight !== null) {
      return flushInFlight;
    }

    flushInFlight = (async () => {
      const result = await flush(asyncStorageQueue, {
        sendPhoto: async (entry) =>
          postJson("/analysis/photo-blocking", {
            depth: entry.depth,
            eatenAt: entry.createdAt,
            image: await readPhoto(entry),
            mediaType: "image/jpeg",
            note: entry.note,
            requestId: entry.id,
          }),
        sendPost: (entry) =>
          postJson(entry.path ?? "/meals", JSON.parse(entry.payload)),
        // Eaten when it was logged, not when the network came back: a lunch
        // replayed at dinner time would otherwise land in the dinner. The
        // queue entry's own name: replaying it is exactly the case it guards against.
        sendText: (entry) =>
          postJson("/analysis/text", {
            eatenAt: entry.createdAt,
            requestId: entry.id,
            source: "text",
            text: entry.payload,
          }),
      });

      for (const answer of result.answers) {
        const meal = mealIn(answer);

        if (meal !== null) {
          mirrorMealToHealth(meal);
        }
      }

      set((state) => ({
        dropped:
          result.dropped.length === 0
            ? state.dropped
            : [...state.dropped, ...result.dropped],
        pendingCount: result.kept,
      }));

      return result.sent;
    })();

    try {
      return await flushInFlight;
    } finally {
      flushInFlight = null;
    }
  },
  forgetPending: async () => {
    set({ pendingCount: await forget(asyncStorageQueue) });
  },
  meal: null,
  pendingCount: 0,
  phase: "idle",
  photo: null,
  quota: null,
  removeItem: async (itemId) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    try {
      set({ meal: kept(await removeMealItem(current.id, itemId)) });
    } catch {
      // The line stays; the meal is never left without one.
    }
  },
  rescale: async (size) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    try {
      set({ meal: kept(await rescaleMeal(current.id, size)) });
    } catch {
      // The meal keeps the portions it had.
    }
  },
  reset: () => {
    run += 1;
    abortStream?.();
    abortStream = null;
    set({
      meal: null,
      phase: "idle",
      photo: null,
      streamedItems: [],
      tips: [],
    });
  },
  resetsAt: null,
  /**
   * The meal is already in the journal by the time it is shown, so fixing one
   * line here is the same write as fixing it later, and never a new analysis.
   */
  resizeItem: async (itemId, quantity, unit) => {
    const current = get().meal;

    if (!current || quantity <= 0) {
      return;
    }

    try {
      set({
        meal: kept(await resizeMealItem(current.id, itemId, quantity, unit)),
      });
    } catch {
      // The line keeps the portion it had.
    }
  },
  retry: async () => {
    if (lastAttempt === null) {
      return;
    }

    await (lastAttempt.kind === "text"
      ? sendText(store, lastAttempt)
      : sendPhoto(store, lastAttempt));
  },
  setMoment: async (mealType) => {
    const current = get().meal;

    if (!current || current.mealType === mealType) {
      return;
    }

    try {
      set({ meal: kept(await setMealMoment(current.id, mealType)) });
    } catch {
      // The meal keeps the moment the model gave it.
    }
  },
  setTime: async (eatenAt) => {
    const current = get().meal;

    if (current === null) {
      return;
    }

    try {
      set({ meal: kept(await setMealTime(current.id, eatenAt)) });

      // The journal groups by day: a meal moved to another one has to change group.
      if (new Date(current.eatenAt).toDateString() !== eatenAt.toDateString()) {
        void useHistoryStore.getState().load();
      }
    } catch {
      // The meal keeps the hour it had.
    }
  },
  startCorrection: () => set({ phase: "correcting" }),
  streamedItems: [],
  swapItem: async (itemId, name) => {
    const current = get().meal;

    if (!current) {
      return;
    }

    try {
      set({ meal: kept(await swapMealItem(current.id, itemId, name)) });
    } catch {
      // The meal keeps the food the model picked; the chip stays offered.
    }
  },
  tips: [],
}));

/**
 * Logs a meal made without a model (written by hand, repeated, scanned) and
 * keeps it to send later when the network or the server is away. The request
 * id is the entry's name, so a send whose answer was lost lands once.
 */
export const sendOrQueue = async <Body extends Record<string, unknown>>(
  path: string,
  body: Body
): Promise<LogResult> => {
  const requestId = newRequestId();
  const payload = { ...body, requestId };

  try {
    const answer = await apiFetch<unknown>(path, {
      body: JSON.stringify(payload),
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    const meal = mealIn(answer);

    if (meal === null) {
      return { status: "error" };
    }

    mirrorMealToHealth(meal);

    return { meal, status: "logged" };
  } catch (error) {
    if (!LATER.has(messageOf(error))) {
      return { status: "error" };
    }

    await queue(
      useAnalysisStore,
      makeEntry("post", JSON.stringify(payload), new Date(), {
        id: requestId,
        path,
      })
    );

    return { status: "queued" };
  }
};
