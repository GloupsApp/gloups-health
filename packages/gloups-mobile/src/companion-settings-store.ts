import { healthStoragePurpose } from "@gloups/shared/contracts";
import type {
  CompanionCommand,
  CompanionSettings,
} from "@gloups/shared/contracts";
import { AccountApiError } from "@gloups/shared/contracts/client";
import type { CompanionClient } from "@gloups/shared/contracts/client";

type SettingsCommand = Extract<CompanionCommand, { kind: "settings" }>;

type Focus = CompanionSettings["focus"];

interface SettingsDraft {
  kind: "focus" | "storage";
  focus: Focus;
}

interface PendingSettings {
  settings: CompanionSettings;
  command: SettingsCommand;
}

export type CompanionSettingsState =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | {
      kind: "ready";
      settings: CompanionSettings;
      notice: "saved" | "reconciled" | null;
    }
  | {
      kind: "draft";
      settings: CompanionSettings;
      draft: SettingsDraft;
      issue: "rejected" | "rate-limited" | null;
    }
  | (PendingSettings & {
      kind: "submitting";
      phase: "submit" | "reconcile" | "refresh";
    })
  | (PendingSettings & {
      kind: "uncertain";
      outcome: "unknown" | "committed";
    })
  | { kind: "conflict"; settings: CompanionSettings };

export const createCompanionSettingsStore = ({
  client,
  newRequestId,
  onAuthenticationRequired,
}: {
  client: Pick<CompanionClient, "settings" | "result"> & {
    submit: (
      command: SettingsCommand,
      signal?: AbortSignal
    ) => ReturnType<CompanionClient["submit"]>;
  };
  newRequestId: () => string;
  onAuthenticationRequired: () => void;
}) => {
  let state: CompanionSettingsState = { kind: "loading" };
  let active = false;
  let generation = 0;
  let activeRequest: AbortController | null = null;
  const listeners = new Set<() => void>();

  const publish = (next: CompanionSettingsState) => {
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

  const needsAuthentication = (error: AccountApiError | null) => {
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

  const reload = async () => {
    if (
      !active ||
      state.kind === "submitting" ||
      state.kind === "uncertain" ||
      state.kind === "draft"
    ) {
      return;
    }

    const request = beginRequest();
    publish({ kind: "loading" });

    try {
      const settings = await client.settings(request.signal);

      if (request.isCurrent()) {
        publish({ kind: "ready", notice: null, settings });
      }
    } catch (error) {
      if (
        request.isCurrent() &&
        !needsAuthentication(error instanceof AccountApiError ? error : null)
      ) {
        publish({ kind: "unavailable" });
      }
    }
  };

  const commandFailed = (
    pending: PendingSettings,
    error: AccountApiError | null
  ) => {
    if (needsAuthentication(error)) {
      return;
    }

    if (error?.status === 409) {
      publish({ kind: "conflict", settings: pending.settings });

      return;
    }

    if (error !== null && error.status >= 400 && error.status < 500) {
      publish({
        draft: { focus: pending.command.focus, kind: "storage" },
        issue: error.status === 429 ? "rate-limited" : "rejected",
        kind: "draft",
        settings: pending.settings,
      });

      return;
    }

    publish({ ...pending, kind: "uncertain", outcome: "unknown" });
  };

  const save = async (granted: boolean) => {
    if (!active || state.kind !== "draft" || state.draft.kind !== "storage") {
      return;
    }

    const pending: PendingSettings = {
      command: {
        expectedSettingsRevision: state.settings.revision,
        focus: state.draft.focus,
        kind: "settings",
        requestId: newRequestId(),
        storage: {
          granted,
          wordingVersion: healthStoragePurpose.wordingVersion,
        },
      },
      settings: state.settings,
    };

    const request = beginRequest();
    publish({ ...pending, kind: "submitting", phase: "submit" });

    try {
      const result = await client.submit(pending.command, request.signal);

      if (request.isCurrent()) {
        publish({ kind: "ready", notice: "saved", settings: result.settings });
      }
    } catch (error) {
      if (request.isCurrent()) {
        commandFailed(pending, error instanceof AccountApiError ? error : null);
      }
    }
  };

  const reconcile = async (
    pending: PendingSettings,
    request: ReturnType<typeof beginRequest>
  ) => {
    try {
      await client.result(pending.command.requestId, request.signal);

      return request.isCurrent();
    } catch (error) {
      if (!request.isCurrent()) {
        return false;
      }

      const apiError = error instanceof AccountApiError ? error : null;

      if (apiError?.status !== 404) {
        if (!needsAuthentication(apiError)) {
          publish({ ...pending, kind: "uncertain", outcome: "unknown" });
        }

        return false;
      }
    }

    publish({ ...pending, kind: "submitting", phase: "submit" });

    try {
      await client.submit(pending.command, request.signal);

      return request.isCurrent();
    } catch (error) {
      if (request.isCurrent()) {
        commandFailed(pending, error instanceof AccountApiError ? error : null);
      }

      return false;
    }
  };

  const retry = async () => {
    if (!active || state.kind !== "uncertain") {
      return;
    }

    const pending: PendingSettings = {
      command: state.command,
      settings: state.settings,
    };

    const { outcome } = state;
    const request = beginRequest();
    publish({
      ...pending,
      kind: "submitting",
      phase: outcome === "committed" ? "refresh" : "reconcile",
    });

    if (outcome === "unknown" && !(await reconcile(pending, request))) {
      return;
    }

    if (!request.isCurrent()) {
      return;
    }

    publish({ ...pending, kind: "submitting", phase: "refresh" });

    try {
      const settings = await client.settings(request.signal);

      if (request.isCurrent()) {
        publish({ kind: "ready", notice: "reconciled", settings });
      }
    } catch (error) {
      if (!request.isCurrent()) {
        return;
      }

      if (
        !needsAuthentication(error instanceof AccountApiError ? error : null)
      ) {
        publish({ ...pending, kind: "uncertain", outcome: "committed" });
      }
    }
  };

  return {
    beginDraft: () => {
      if (active && state.kind === "ready") {
        publish({
          draft: { focus: state.settings.focus, kind: "focus" },
          issue: null,
          kind: "draft",
          settings: state.settings,
        });
      }
    },
    cancelDraft: () => {
      if (active && state.kind === "draft") {
        publish({ kind: "ready", notice: null, settings: state.settings });
      }
    },
    continueToStorage: () => {
      if (active && state.kind === "draft" && state.draft.kind === "focus") {
        publish({
          ...state,
          draft: { focus: state.draft.focus, kind: "storage" },
          issue: null,
        });
      }
    },
    editFocus: () => {
      if (active && state.kind === "draft") {
        publish({
          ...state,
          draft: { ...state.draft, kind: "focus" },
          issue: null,
        });
      }
    },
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
    selectFocus: (focus: Focus) => {
      if (active && state.kind === "draft" && state.draft.kind === "focus") {
        publish({ ...state, draft: { focus, kind: "focus" } });
      }
    },
    skipFocus: () => {
      if (active && state.kind === "draft" && state.draft.kind === "focus") {
        publish({
          ...state,
          draft: { focus: null, kind: "storage" },
          issue: null,
        });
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
