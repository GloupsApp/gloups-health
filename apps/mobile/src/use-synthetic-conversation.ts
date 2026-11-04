import type { ConversationChange, ConversationView } from "@gloups/contracts";
import { AccountApiError } from "@gloups/contracts/client";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { SessionRetiredError } from "./auth-client";
import { openCompanionSession } from "./companion-client";

interface ChangeState {
  kind: "sending" | "uncertain";
  change: ConversationChange;
}

type ReadState =
  | { kind: "loading" | "failed" }
  | { kind: "ready"; view: ConversationView };

interface ActiveScope {
  controller: AbortController;
  reading: boolean;
  version: number;
}

export const useSyntheticConversation = (
  accountId: string,
  briefRequestId: string,
  refreshAccount: () => void
) => {
  const [read, setRead] = useState<ReadState>({ kind: "loading" });
  const [command, setCommand] = useState<ChangeState>();
  const active = useRef<ActiveScope | null>(null);

  const reload = useCallback(async () => {
    const scope = active.current;

    if (scope === null || scope.reading) {
      return;
    }

    scope.reading = true;

    const {
      controller: { signal },
      version,
    } = scope;

    try {
      const { client, assertCurrent } = await openCompanionSession(
        accountId,
        signal
      );

      const view = await client.conversation(briefRequestId, signal);
      await assertCurrent();
      scope.reading = false;

      if (!signal.aborted && version === scope.version) {
        setRead({ kind: "ready", view });
      }
    } catch (error) {
      scope.reading = false;

      if (signal.aborted || version !== scope.version) {
        return;
      }

      setRead({ kind: "failed" });

      if (
        error instanceof SessionRetiredError ||
        (error instanceof AccountApiError && error.status === 401)
      ) {
        refreshAccount();
      }
    }
  }, [accountId, briefRequestId, refreshAccount]);

  useFocusEffect(
    useCallback(() => {
      const retire = () => {
        active.current?.controller.abort();
        active.current = null;
      };

      const update = (visible: boolean) => {
        retire();
        setRead({ kind: "loading" });
        setCommand(undefined);

        if (visible) {
          active.current = {
            controller: new AbortController(),
            reading: false,
            version: 0,
          };
          void reload();
        }
      };

      update(AppState.currentState === "active");

      const subscription = AppState.addEventListener("change", (next) =>
        update(next === "active")
      );

      return () => {
        subscription.remove();
        retire();
      };
    }, [reload])
  );

  const send = async (change: ConversationChange) => {
    const scope = active.current;

    if (scope === null) {
      return;
    }

    scope.version += 1;

    const {
      controller: { signal },
      version,
    } = scope;

    setCommand({ change, kind: "sending" });

    try {
      const { client, assertCurrent } = await openCompanionSession(
        accountId,
        signal
      );

      const view = await client.changeConversation(
        briefRequestId,
        change,
        signal
      );

      await assertCurrent();

      if (!signal.aborted && version === scope.version) {
        scope.version += 1;
        setCommand(undefined);
        setRead({ kind: "ready", view });
      }
    } catch (error) {
      if (signal.aborted || version !== scope.version) {
        return;
      }

      if (
        error instanceof SessionRetiredError ||
        (error instanceof AccountApiError && error.status === 401)
      ) {
        refreshAccount();
      }

      setCommand({ change, kind: "uncertain" });
      void reload();
    }
  };

  const pending =
    read.kind === "ready" &&
    read.view.state === "ready" &&
    read.view.exchanges.some(({ state }) => state === "pending");

  const waiting =
    command?.kind === "sending" && command.change.kind === "question";

  const changing =
    command?.kind === "sending" && command.change.kind !== "question";

  useEffect(() => {
    if (changing || !(pending || waiting)) {
      return;
    }

    const timer = setInterval(() => {
      void reload();
    }, 800);

    return () => clearInterval(timer);
  }, [changing, pending, reload, waiting]);

  return { command, read, reload, send };
};
