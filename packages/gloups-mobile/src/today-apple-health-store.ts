import type {
  AppleHealthMovementView,
  AppleHealthSleepView,
} from "@gloups/shared/contracts";
import { AccountApiError } from "@gloups/shared/contracts/client";

import { appleHealth } from "./apple-health";
import type { HealthStream } from "./apple-health";
import {
  healthStreams,
  openHealthSession,
  streamNeedsRefresh,
  syncAppleHealth,
} from "./apple-health-sync";
import { SessionRetiredError } from "./auth-client";
import type { DaySelection } from "./day-selection";

const cardStreams = {
  movement: ["steps", "active_energy", "exercise"],
  sleep: ["sleep"],
  workouts: ["workout"],
} satisfies Record<string, readonly HealthStream[]>;

type HealthCard = keyof typeof cardStreams;

type Action = "read" | "import";

type Intent =
  | { kind: "focus" }
  | { kind: "card"; card: HealthCard; action: Action };

const cards: readonly HealthCard[] = ["sleep", "movement", "workouts"];

const connectionNotices = {
  another_device:
    "Apple Health is connected to another device. Manage the connection in Settings.",
  completed: null,
  idle: null,
  paused: "Apple Health imports are paused. Resume in Settings.",
} satisfies Record<
  Awaited<ReturnType<typeof syncAppleHealth>>["state"],
  string | null
>;

export interface AppleHealthCardState<View> {
  busy: boolean;
  connectionNotice: string | null;
  failed: boolean;
  importing: boolean;
  onAction: (action: Action) => void;
  view: View | null;
}

export interface TodayAppleHealth {
  movement: AppleHealthCardState<AppleHealthMovementView>;
  sleep: AppleHealthCardState<AppleHealthSleepView>;
  workouts: AppleHealthCardState<AppleHealthMovementView>;
}

interface State {
  connectionNotice: string | null;
  daily: { selection: DaySelection; view: AppleHealthMovementView } | null;
  failed: readonly HealthCard[];
  failedViews: { daily: boolean; sleep: boolean };
  pending: Intent | null;
  sleep: { timeZone: string; view: AppleHealthSleepView } | null;
}

const readRequiresAuthentication = (read: PromiseSettledResult<unknown>) =>
  read.status === "rejected" &&
  read.reason instanceof AccountApiError &&
  read.reason.status === 401;

export const createTodayAppleHealthStore = (
  accountId: string,
  onAuthenticationRequired: () => void
) => {
  let state: State = {
    connectionNotice: null,
    daily: null,
    failed: [],
    failedViews: { daily: false, sleep: false },
    pending: null,
    sleep: null,
  };

  let focus: { request: AbortController; selection: DaySelection } | null =
    null;

  let active: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const publish = (next: Partial<State>) => {
    state = { ...state, ...next };

    for (const listener of listeners) {
      listener();
    }
  };

  const perform = async (
    selection: DaySelection,
    signal: AbortSignal,
    intent: Intent
  ) => {
    const targets = intent.kind === "focus" ? cards : [intent.card];
    const loadsSleep = targets.includes("sleep");
    const loadsDaily = targets.some((card) => card !== "sleep");

    const priorFailures = state.failed.filter(
      (card) => !targets.includes(card)
    );

    try {
      signal.throwIfAborted();
      publish({ failed: priorFailures, pending: intent });

      const context = await openHealthSession(accountId, signal);
      const { assertCurrent, client } = context;

      const readView = async <Name extends "sleep" | "daily">(
        name: Name,
        read: () => Promise<NonNullable<State[Name]>>
      ) => {
        try {
          const view = await read();
          await assertCurrent();
          publish({
            failedViews: { ...state.failedViews, [name]: false },
            [name]: view,
          });
        } catch (error) {
          await assertCurrent();
          publish({ failedViews: { ...state.failedViews, [name]: true } });
          throw error;
        }
      };

      const readSleep = () =>
        readView("sleep", async () => ({
          timeZone: selection.timeZone,
          view: await client.sleep(selection.timeZone, signal),
        }));

      const readDaily = () =>
        readView("daily", async () => ({
          selection,
          view: await client.movement(selection, signal),
        }));

      const [connection, sleep, daily] = await Promise.allSettled([
        client.connection(signal),
        loadsSleep ? readSleep() : undefined,
        loadsDaily ? readDaily() : undefined,
      ]);

      await assertCurrent();

      if (connection.status === "rejected") {
        throw connection.reason;
      }

      if ([sleep, daily].some(readRequiresAuthentication)) {
        onAuthenticationRequired();

        return;
      }

      const sync = await syncAppleHealth(context, connection.value, {
        action: intent.kind === "focus" ? "read" : intent.action,
        streams:
          intent.kind === "focus" ? healthStreams : cardStreams[intent.card],
      });

      await assertCurrent();

      const results = sync.state === "completed" ? sync.streams : [];
      const failures = results.filter((result) => result.state === "failed");

      if (failures.some(({ needsAuthentication }) => needsAuthentication)) {
        onAuthenticationRequired();

        return;
      }

      const changed = results.filter(streamNeedsRefresh);
      const refreshSleep = changed.some(({ stream }) => stream === "sleep");
      const refreshDaily = changed.some(({ stream }) => stream !== "sleep");

      const [updatedSleep, updatedDaily] = await Promise.allSettled([
        refreshSleep ? readSleep() : undefined,
        refreshDaily ? readDaily() : undefined,
      ]);

      await assertCurrent();

      if ([updatedSleep, updatedDaily].some(readRequiresAuthentication)) {
        onAuthenticationRequired();

        return;
      }

      const failed = targets.filter((card) => {
        const streams: readonly HealthStream[] = cardStreams[card];

        return failures.some(({ stream }) => streams.includes(stream));
      });

      publish({
        connectionNotice: connectionNotices[sync.state],
        failed: [...priorFailures, ...failed],
      });
    } catch (error) {
      if (!signal.aborted && !(error instanceof SessionRetiredError)) {
        if (error instanceof AccountApiError && error.status === 401) {
          onAuthenticationRequired();
        } else {
          publish({ failed: [...priorFailures, ...targets] });
        }
      }
    }
  };

  const run = async (intent: Intent) => {
    if (active !== null || focus === null || appleHealth === null) {
      return;
    }

    const { request, selection } = focus;

    const task = Promise.resolve().then(() =>
      perform(selection, request.signal, intent)
    );

    active = task;

    try {
      await task;
    } finally {
      active = null;
      publish({ pending: null });
    }
  };

  const retire = () => {
    focus?.request.abort();
    focus = null;
  };

  return {
    act: (card: HealthCard, action: Action) =>
      run({ action, card, kind: "card" }),
    getSnapshot: () => state,
    retire,
    start: async (selection: DaySelection) => {
      retire();
      const request = new AbortController();
      focus = { request, selection };

      if (active !== null) {
        await active;
      }

      if (!request.signal.aborted) {
        await run({ kind: "focus" });
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};
