import { checkInCommandResultSchema } from "@gloups/contracts";
import type {
  CheckIn,
  CheckInRating,
  CompanionCommand,
  CompanionCommandResult,
  CompanionDayView,
  CompanionSettings,
} from "@gloups/contracts";
import { AccountApiError } from "@gloups/contracts/client";
import type { CompanionClient } from "@gloups/contracts/client";

import { resolveObservationTime } from "./check-in-observation-time";
import type { ObservationTimeResolution } from "./check-in-observation-time";
import { localDay } from "./day-selection";
import type { DaySelection } from "./day-selection";

type CreateCheckIn = Extract<CompanionCommand, { kind: "create_check_in" }>;

type EditCheckIn = Extract<CompanionCommand, { kind: "edit_check_in" }>;

type CheckInMutation = Extract<
  CompanionCommand,
  { kind: `${string}_check_in` }
>;

type EmptyDay = Extract<CompanionDayView["day"], { state: "empty" }>;

type RecordedDay = Extract<CompanionDayView["day"], { state: "recorded" }>;

type RetainedDay = Extract<CompanionDayView["day"], { state: "restricted" }> & {
  retained: true;
};

type CheckInEditDraft = Pick<CheckIn, "energy" | "mood"> & { note: string };

type CheckInConfirmation =
  | { kind: "direct"; appliedRevision: number }
  | { kind: "reconciled" };

export interface CheckInDraft {
  energy: CheckInRating | null;
  mood: CheckInRating | null;
  note: string;
  observation:
    | { kind: "current"; observedAt: string }
    | {
        kind: "historical";
        localTime: string;
        resolution: ObservationTimeResolution;
        selectedAt: string | null;
      };
}

export type CheckInState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "ready"; view: CompanionDayView }
  | {
      kind: "draft";
      settings: CompanionSettings;
      day: EmptyDay;
      draft: CheckInDraft;
    }
  | {
      kind: "edit-draft";
      settings: CompanionSettings;
      day: RecordedDay;
      draft: CheckInEditDraft;
    }
  | { kind: "confirming-removal"; dayRevision: number }
  | {
      kind: "submitting";
      command: CheckInMutation;
      phase: "submit" | "reconcile" | "refresh";
    }
  | {
      kind: "uncertain";
      command: CheckInMutation;
      outcome: "unknown" | "committed";
    }
  | {
      kind: "conflict";
      reason: "changed" | "storage" | "rejected" | "rate-limited";
    }
  | {
      kind: "committed";
      notice: "saved" | "updated" | "removed" | "reconciled";
      view: CompanionDayView;
    };

export const checkInObservedAt = (draft: CheckInDraft): string | null => {
  const { observation } = draft;

  switch (observation.kind) {
    case "current": {
      return observation.observedAt;
    }

    case "historical": {
      const { resolution } = observation;

      switch (resolution.kind) {
        case "invalid":
        case "gap": {
          return null;
        }

        case "unique": {
          return resolution.choice.observedAt;
        }

        case "ambiguous": {
          return (
            resolution.choices.find(
              (choice) => choice.observedAt === observation.selectedAt
            )?.observedAt ?? null
          );
        }

        default: {
          const exhaustive: never = resolution;

          return exhaustive;
        }
      }
    }

    default: {
      const exhaustive: never = observation;

      return exhaustive;
    }
  }
};

export const canSaveCheckIn = (draft: CheckInDraft) =>
  draft.energy !== null &&
  draft.mood !== null &&
  draft.note.length <= 500 &&
  checkInObservedAt(draft) !== null;

export const canBeginCheckIn = (
  view: CompanionDayView,
  today: DaySelection
): view is CompanionDayView & { day: EmptyDay } =>
  view.day.state === "empty" &&
  view.settings.storage?.granted === true &&
  view.day.date <= today.date;

export const canEditCheckIn = (
  view: CompanionDayView
): view is CompanionDayView & { day: RecordedDay } =>
  view.settings.storage?.granted === true && view.day.state === "recorded";

export const canRemoveCheckIn = (
  view: CompanionDayView
): view is CompanionDayView & { day: RecordedDay | RetainedDay } =>
  view.day.state === "recorded" ||
  (view.day.state === "restricted" && view.day.retained);

const confirmResult = (
  result: CompanionCommandResult,
  command: CheckInMutation
) => {
  const confirmed = checkInCommandResultSchema.parse(result);

  if (
    confirmed.requestId !== command.requestId ||
    confirmed.day.date !== command.calendarDate
  ) {
    throw new Error("The API returned a different check-in receipt.");
  }

  return confirmed;
};

const committedNotice = (
  command: CheckInMutation,
  appliedRevision: number,
  view: CompanionDayView
): Extract<CheckInState, { kind: "committed" }>["notice"] => {
  const { day } = view;

  if (day.revision !== appliedRevision) {
    return "reconciled";
  }

  switch (command.kind) {
    case "create_check_in":
    case "edit_check_in": {
      if (
        view.settings.storage?.granted !== true ||
        day.state !== "recorded" ||
        day.checkIn.energy !== command.energy ||
        day.checkIn.mood !== command.mood ||
        day.checkIn.note !== command.note
      ) {
        return "reconciled";
      }

      if (
        command.kind === "create_check_in" &&
        (day.checkIn.observedAt !== command.observedAt ||
          day.checkIn.timeZone !== command.timeZone)
      ) {
        return "reconciled";
      }

      return command.kind === "create_check_in" ? "saved" : "updated";
    }

    case "delete_check_in": {
      return day.state === "empty" ||
        (day.state === "restricted" && !day.retained)
        ? "removed"
        : "reconciled";
    }

    default: {
      const exhaustive: never = command;

      return exhaustive;
    }
  }
};

export const createCheckInStore = ({
  client,
  newRequestId,
  now,
  onAuthenticationRequired,
  onChanged,
  selection,
}: {
  client: Pick<CompanionClient, "day" | "result"> & {
    submit: (
      command: CheckInMutation,
      signal?: AbortSignal
    ) => ReturnType<CompanionClient["submit"]>;
  };
  newRequestId: () => string;
  now: () => Date;
  onAuthenticationRequired: () => void;
  onChanged?: () => void;
  selection: DaySelection;
}) => {
  let state: CheckInState = { kind: "loading" };
  let active = false;
  let generation = 0;
  let activeRequest: AbortController | null = null;
  const listeners = new Set<() => void>();

  const publish = (next: CheckInState) => {
    state = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const beginRequest = () => {
    generation += 1;
    activeRequest?.abort();
    const request = new AbortController();
    activeRequest = request;
    const current = generation;

    return {
      isCurrent: () => active && current === generation,
      signal: request.signal,
    };
  };

  const requireAuthentication = (error: AccountApiError | null) => {
    if (
      error !== null &&
      [401, 403].includes(error.status) &&
      ["AUTH_REQUIRED", "EMAIL_UNVERIFIED"].includes(error.code)
    ) {
      publish({ kind: "loading" });
      onAuthenticationRequired();

      return true;
    }

    return false;
  };

  const currentView = (view: CompanionDayView): CompanionDayView => {
    if (view.day.date !== selection.date) {
      throw new Error("The API returned a different calendar day.");
    }

    if (
      view.settings.storage?.granted !== true &&
      view.day.state === "recorded"
    ) {
      return {
        day: {
          date: view.day.date,
          retained: true,
          revision: view.day.revision,
          state: "restricted",
        },
        settings: view.settings,
      };
    }

    return view;
  };

  const reload = async () => {
    if (
      !active ||
      state.kind === "draft" ||
      state.kind === "edit-draft" ||
      state.kind === "confirming-removal" ||
      state.kind === "submitting" ||
      state.kind === "uncertain"
    ) {
      return;
    }

    const request = beginRequest();
    publish({ kind: "loading" });

    try {
      const view = await client.day(selection.date, request.signal);

      if (request.isCurrent()) {
        publish({ kind: "ready", view: currentView(view) });
      }
    } catch (error) {
      if (
        request.isCurrent() &&
        !requireAuthentication(error instanceof AccountApiError ? error : null)
      ) {
        publish({ kind: "unavailable" });
      }
    }
  };

  const commandFailed = (
    command: CheckInMutation,
    error: AccountApiError | null
  ) => {
    if (requireAuthentication(error)) {
      return;
    }

    if (error !== null && error.status >= 400 && error.status < 500) {
      let reason: Extract<CheckInState, { kind: "conflict" }>["reason"] =
        "rejected";

      if (error.status === 409) {
        reason = "changed";
      } else if (error.code === "STORAGE_REQUIRED") {
        reason = "storage";
      } else if (error.status === 429) {
        reason = "rate-limited";
      }

      publish({ kind: "conflict", reason });

      return;
    }

    publish({ command, kind: "uncertain", outcome: "unknown" });
  };

  const refreshCommitted = async (
    command: CheckInMutation,
    request: ReturnType<typeof beginRequest>,
    confirmation: CheckInConfirmation
  ) => {
    publish({ command, kind: "submitting", phase: "refresh" });
    onChanged?.();

    try {
      const view = await client.day(selection.date, request.signal);

      if (request.isCurrent()) {
        const current = currentView(view);

        publish({
          kind: "committed",
          notice:
            confirmation.kind === "direct"
              ? committedNotice(command, confirmation.appliedRevision, current)
              : "reconciled",
          view: current,
        });
      }
    } catch (error) {
      if (
        request.isCurrent() &&
        !requireAuthentication(error instanceof AccountApiError ? error : null)
      ) {
        publish({ command, kind: "uncertain", outcome: "committed" });
      }
    }
  };

  const dispatch = async (
    command: CheckInMutation,
    request: ReturnType<typeof beginRequest>,
    confirmation: "direct" | "reconciled"
  ) => {
    publish({ command, kind: "submitting", phase: "submit" });
    let receipt: ReturnType<typeof confirmResult>;

    try {
      const result = await client.submit(command, request.signal);

      if (!request.isCurrent()) {
        return;
      }

      receipt = confirmResult(result, command);
    } catch (error) {
      if (request.isCurrent()) {
        commandFailed(command, error instanceof AccountApiError ? error : null);
      }

      return;
    }

    await refreshCommitted(
      command,
      request,
      confirmation === "direct"
        ? { appliedRevision: receipt.appliedRevision, kind: "direct" }
        : { kind: "reconciled" }
    );
  };

  const save = async () => {
    if (!active || state.kind !== "draft") {
      return;
    }

    const { draft } = state;
    const observedAt = checkInObservedAt(draft);

    if (
      draft.energy === null ||
      draft.mood === null ||
      draft.note.length > 500 ||
      observedAt === null ||
      selection.date > localDay(now(), selection.timeZone).date
    ) {
      return;
    }

    const command: CreateCheckIn = {
      calendarDate: selection.date,
      energy: draft.energy,
      expectedDayRevision: state.day.revision,
      expectedSettingsRevision: state.settings.revision,
      kind: "create_check_in",
      mood: draft.mood,
      observedAt,
      requestId: newRequestId(),
      timeZone: selection.timeZone,
    };

    const note = draft.note.trim();

    if (note !== "") {
      command.note = note;
    }

    await dispatch(command, beginRequest(), "direct");
  };

  const saveChanges = async () => {
    if (
      !active ||
      state.kind !== "edit-draft" ||
      state.draft.note.length > 500
    ) {
      return;
    }

    const command: EditCheckIn = {
      calendarDate: selection.date,
      energy: state.draft.energy,
      expectedDayRevision: state.day.revision,
      expectedSettingsRevision: state.settings.revision,
      kind: "edit_check_in",
      mood: state.draft.mood,
      requestId: newRequestId(),
    };

    const note = state.draft.note.trim();

    if (note !== "") {
      command.note = note;
    }

    await dispatch(command, beginRequest(), "direct");
  };

  const confirmRemoval = async () => {
    if (!active || state.kind !== "confirming-removal") {
      return;
    }

    await dispatch(
      {
        calendarDate: selection.date,
        expectedDayRevision: state.dayRevision,
        kind: "delete_check_in",
        requestId: newRequestId(),
      },
      beginRequest(),
      "direct"
    );
  };

  const retry = async () => {
    if (!active || state.kind !== "uncertain") {
      return;
    }

    const { command, outcome } = state;
    const request = beginRequest();

    if (outcome === "committed") {
      await refreshCommitted(command, request, { kind: "reconciled" });

      return;
    }

    publish({ command, kind: "submitting", phase: "reconcile" });

    try {
      const result = await client.result(command.requestId, request.signal);

      if (!request.isCurrent()) {
        return;
      }

      confirmResult(result, command);
    } catch (error) {
      if (!request.isCurrent()) {
        return;
      }

      if (error instanceof AccountApiError && error.status === 404) {
        await dispatch(command, request, "reconciled");
      } else if (
        !requireAuthentication(error instanceof AccountApiError ? error : null)
      ) {
        publish({ command, kind: "uncertain", outcome: "unknown" });
      }

      return;
    }

    await refreshCommitted(command, request, { kind: "reconciled" });
  };

  return {
    beginDraft: () => {
      if (!active || (state.kind !== "ready" && state.kind !== "committed")) {
        return;
      }

      const instant = now();
      const today = localDay(instant, selection.timeZone);

      if (!canBeginCheckIn(state.view, today)) {
        return;
      }

      const observation: CheckInDraft["observation"] =
        selection.date === today.date
          ? { kind: "current", observedAt: instant.toISOString() }
          : {
              kind: "historical",
              localTime: "",
              resolution: { issue: "time", kind: "invalid" },
              selectedAt: null,
            };

      publish({
        day: state.view.day,
        draft: { energy: null, mood: null, note: "", observation },
        kind: "draft",
        settings: state.view.settings,
      });
    },
    beginEdit: () => {
      if (
        !active ||
        (state.kind !== "ready" && state.kind !== "committed") ||
        !canEditCheckIn(state.view)
      ) {
        return;
      }

      const { day, settings } = state.view;

      publish({
        day,
        draft: {
          energy: day.checkIn.energy,
          mood: day.checkIn.mood,
          note: day.checkIn.note ?? "",
        },
        kind: "edit-draft",
        settings,
      });
    },
    beginRemoval: () => {
      if (
        active &&
        (state.kind === "ready" || state.kind === "committed") &&
        canRemoveCheckIn(state.view)
      ) {
        publish({
          dayRevision: state.view.day.revision,
          kind: "confirming-removal",
        });
      }
    },
    cancelDraft: () => {
      if (active && (state.kind === "draft" || state.kind === "edit-draft")) {
        publish({ kind: "loading" });
        void reload();
      }
    },
    cancelRemoval: () => {
      if (active && state.kind === "confirming-removal") {
        publish({ kind: "loading" });
        void reload();
      }
    },
    chooseObservation: (observedAt: string) => {
      if (
        !active ||
        state.kind !== "draft" ||
        state.draft.observation.kind !== "historical" ||
        state.draft.observation.resolution.kind !== "ambiguous" ||
        !state.draft.observation.resolution.choices.some(
          (choice) => choice.observedAt === observedAt
        )
      ) {
        return;
      }

      publish({
        ...state,
        draft: {
          ...state.draft,
          observation: { ...state.draft.observation, selectedAt: observedAt },
        },
      });
    },
    confirmRemoval,
    getSnapshot: () => state,
    reload,
    retire: () => {
      active = false;
      generation += 1;
      activeRequest?.abort();
      activeRequest = null;
      publish({ kind: "loading" });
    },
    retry,
    save,
    saveChanges,
    selectRating: (field: "energy" | "mood", value: CheckInRating) => {
      if (active && state.kind === "draft") {
        publish({
          ...state,
          draft: { ...state.draft, [field]: value },
        });
      }

      if (active && state.kind === "edit-draft") {
        publish({
          ...state,
          draft: { ...state.draft, [field]: value },
        });
      }
    },
    setLocalTime: (localTime: string) => {
      if (
        active &&
        state.kind === "draft" &&
        state.draft.observation.kind === "historical"
      ) {
        publish({
          ...state,
          draft: {
            ...state.draft,
            observation: {
              kind: "historical",
              localTime,
              resolution: resolveObservationTime({ ...selection, localTime }),
              selectedAt: null,
            },
          },
        });
      }
    },
    setNote: (note: string) => {
      if (active && state.kind === "draft") {
        publish({ ...state, draft: { ...state.draft, note } });
      }

      if (active && state.kind === "edit-draft") {
        publish({ ...state, draft: { ...state.draft, note } });
      }
    },
    start: () => {
      active = true;

      return reload();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};
