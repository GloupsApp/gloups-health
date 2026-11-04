import { AccountApiError } from "@gloups/contracts/client";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { AppState } from "react-native";

import { SessionRetiredError } from "./auth-client";
import { openCompanionSession } from "./companion-client";
import type { CompanionClient } from "./companion-client";

type ReadResult<Value> =
  | { request: string; kind: "failed" }
  | { request: string; kind: "ready"; value: Value };

export const useCompanionRead = <Value>(
  accountId: string,
  identity: string,
  read: (client: CompanionClient, signal: AbortSignal) => Promise<Value>,
  onAuthenticationRequired: () => void
) => {
  const [result, setResult] = useState<ReadResult<Value>>();
  const [attempt, setAttempt] = useState(0);
  const request = `${accountId}:${identity}:${attempt}`;

  useFocusEffect(
    useCallback(() => {
      let controller = new AbortController();

      const load = async (signal: AbortSignal) => {
        setResult(undefined);

        try {
          const { assertCurrent, client } = await openCompanionSession(
            accountId,
            signal
          );

          const value = await read(client, signal);
          await assertCurrent();

          if (!signal.aborted) {
            setResult({ kind: "ready", request, value });
          }
        } catch (error) {
          if (signal.aborted) {
            return;
          }

          setResult({ kind: "failed", request });

          if (
            error instanceof SessionRetiredError ||
            (error instanceof AccountApiError && error.status === 401)
          ) {
            onAuthenticationRequired();
          }
        }
      };

      const update = (active: boolean) => {
        controller.abort();

        if (active) {
          controller = new AbortController();
          void load(controller.signal);
        }
      };

      update(AppState.currentState === "active");

      const subscription = AppState.addEventListener("change", (next) =>
        update(next === "active")
      );

      return () => {
        subscription.remove();
        controller.abort();
      };
    }, [accountId, onAuthenticationRequired, read, request])
  );

  return {
    reload: () => setAttempt((current) => current + 1),
    state: result?.request === request ? result : { kind: "loading" as const },
  };
};
