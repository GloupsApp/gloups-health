import type { AccountView } from "@gloups/shared/contracts";
import { AccountApiError } from "@gloups/shared/contracts/client";
import { telemetryNow } from "@gloups/shared/observability/mobile";
import { useMemo, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { accountClient, authClient, signOut } from "./auth-client";
import { telemetry } from "./telemetry";

type AccountState =
  | { status: "loading" | "unavailable"; accountId: string | null }
  | { status: "signed-out"; remoteSignOutUnconfirmed?: boolean }
  | { status: "authenticated"; data: AccountView };

const accountIdFor = (state: AccountState) => {
  if (state.status === "authenticated") {
    return state.data.account.id;
  }

  return state.status === "signed-out" ? null : state.accountId;
};

export const createAccountStore = () => {
  let state: AccountState = { accountId: null, status: "loading" };
  let generation = 0;
  let activeRequest: AbortController | null = null;
  let signingOut = false;
  const listeners = new Set<() => void>();
  let subscription: ReturnType<typeof AppState.addEventListener> | null = null;

  const publish = (next: AccountState) => {
    state = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const suspend = (status: "loading" | "unavailable") => {
    publish({ accountId: accountIdFor(state), status });
  };

  const refresh = async () => {
    if (signingOut) {
      return;
    }

    generation += 1;
    const current = generation;
    activeRequest?.abort();
    const request = new AbortController();
    activeRequest = request;
    const started = telemetryNow();

    if (state.status !== "signed-out") {
      suspend("loading");
    }

    try {
      const session = await authClient.getSession({
        fetchOptions: { signal: request.signal },
      });

      if (current !== generation) {
        telemetry(
          "journey",
          "account_refresh",
          "cancelled",
          telemetryNow() - started
        );

        return;
      }

      if (session.error) {
        if (current === generation) {
          telemetry(
            "journey",
            "account_refresh",
            "unavailable",
            telemetryNow() - started
          );
          suspend("unavailable");
        }

        return;
      }

      if (!session.data) {
        if (current === generation) {
          telemetry(
            "journey",
            "account_refresh",
            "unauthenticated",
            telemetryNow() - started
          );
          publish({ status: "signed-out" });
        }

        return;
      }

      const data = await accountClient.current(request.signal);

      if (current === generation) {
        telemetry(
          "journey",
          "account_refresh",
          "success",
          telemetryNow() - started
        );
        publish({ data, status: "authenticated" });
      } else {
        telemetry(
          "journey",
          "account_refresh",
          "cancelled",
          telemetryNow() - started
        );
      }
    } catch (error) {
      if (current === generation) {
        const apiError = error instanceof AccountApiError ? error : null;

        const unauthenticated =
          apiError !== null && [401, 403].includes(apiError.status);

        telemetry(
          "journey",
          "account_refresh",
          unauthenticated ? "unauthenticated" : "unavailable",
          telemetryNow() - started,
          apiError?.requestId
        );

        if (unauthenticated) {
          publish({ status: "signed-out" });
        } else {
          suspend("unavailable");
        }
      } else {
        telemetry(
          "journey",
          "account_refresh",
          "cancelled",
          telemetryNow() - started
        );
      }
    }
  };

  const leave = async () => {
    signingOut = true;
    generation += 1;
    activeRequest?.abort();
    suspend("loading");

    try {
      const confirmed = await signOut();
      signingOut = false;
      publish({ remoteSignOutUnconfirmed: !confirmed, status: "signed-out" });
    } catch {
      signingOut = false;
      suspend("unavailable");
    }
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);

    if (listeners.size === 1) {
      subscription = AppState.addEventListener("change", (status) => {
        if (status === "active") {
          void refresh();
        } else if (status === "background") {
          generation += 1;
          activeRequest?.abort();

          if (state.status === "authenticated") {
            suspend("loading");
          }
        }
      });

      void refresh();
    }

    return () => {
      listeners.delete(listener);

      if (listeners.size === 0) {
        generation += 1;
        activeRequest?.abort();
        subscription?.remove();
        subscription = null;
      }
    };
  };

  return { getSnapshot: () => state, leave, refresh, subscribe };
};

export const useAccountStore = () => {
  const store = useMemo(() => createAccountStore(), []);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);

  return {
    accountId: accountIdFor(state),
    leave: store.leave,
    refresh: store.refresh,
    state,
  };
};
