import {
  AccountApiError,
  createAppleHealthClient,
} from "@gloups/contracts/client";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";

import { appleHealth } from "./apple-health";
import {
  apiUrl,
  captureAccountSession,
  SessionRetiredError,
} from "./auth-client";
import { observedFetch } from "./telemetry";

type Client = ReturnType<typeof createAppleHealthClient>;

type BoundSession = Awaited<ReturnType<typeof captureAccountSession>>;

interface ImportContext {
  client: Client;
  assertCurrent: BoundSession;
  signal: AbortSignal;
}

export interface AppleHealthImportOperations<View> {
  read: (context: ImportContext) => Promise<View>;
  importRecords: (
    view: View,
    context: ImportContext
  ) => Promise<{ view: View; empty: boolean } | null>;
}

export const useAppleHealthImport = <View>(
  accountId: string,
  onAuthenticationRequired: () => void,
  operations: AppleHealthImportOperations<View>
) => {
  const [view, setView] = useState<View | null>(null);
  const [importing, setImporting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [noReadableRecords, setNoReadableRecords] = useState(false);
  const active = useRef<AbortController | null>(null);

  const run = useCallback(
    async (action: "read" | "import") => {
      if (active.current !== null || appleHealth === null) {
        return;
      }

      const request = new AbortController();
      const { signal } = request;
      active.current = request;
      setFailed(false);
      setNoReadableRecords(false);
      setImporting(action === "import");

      try {
        const assertCurrent = await captureAccountSession(accountId, signal);

        const client = createAppleHealthClient(apiUrl, assertCurrent, {
          fetch: observedFetch,
        });

        const context = { assertCurrent, client, signal };
        const current = await operations.read(context);
        await assertCurrent();
        setView(current);

        if (action === "import") {
          const imported = await operations.importRecords(current, context);
          await assertCurrent();

          if (imported !== null) {
            setView(imported.view);
            setNoReadableRecords(imported.empty);
          }
        }
      } catch (error) {
        if (!signal.aborted && !(error instanceof SessionRetiredError)) {
          if (error instanceof AccountApiError && error.status === 401) {
            onAuthenticationRequired();
          } else {
            setFailed(true);
          }
        }
      }

      if (active.current === request) {
        active.current = null;
        setImporting(false);
      }
    },
    [accountId, onAuthenticationRequired, operations]
  );

  useFocusEffect(
    useCallback(() => {
      void run("read");

      return () => {
        active.current?.abort();
        active.current = null;
      };
    }, [run])
  );

  return { failed, importing, noReadableRecords, run, view };
};
