import type { AppleHealthSleepView } from "@gloups/contracts";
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

export const useAppleHealthSleep = (
  accountId: string,
  timeZone: string,
  onAuthenticationRequired: () => void
) => {
  const [view, setView] = useState<AppleHealthSleepView | null>(null);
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

        const current = await client.sleep(timeZone, signal);
        await assertCurrent();
        setView(current);

        if (action === "import" && current.state === "ready") {
          await appleHealth.requestSleepAccess();
          await assertCurrent();
          const samples = await appleHealth.readSleep();
          await assertCurrent();

          const imported = await client.importSleep(
            {
              expectedSettingsRevision: current.settingsRevision,
              samples,
              timeZone,
            },
            signal
          );

          await assertCurrent();
          setView(imported);
          setNoReadableRecords(samples.length === 0);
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
    [accountId, onAuthenticationRequired, timeZone]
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
