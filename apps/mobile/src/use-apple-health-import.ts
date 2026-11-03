import { AccountApiError } from "@gloups/contracts/client";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";

import { appleHealth } from "./apple-health";
import type { HealthStream } from "./apple-health";
import { openHealthSession, syncAppleHealth } from "./apple-health-sync";
import type { ImportContext } from "./apple-health-sync";
import { SessionRetiredError } from "./auth-client";

const connectionNotices = {
  another_device:
    "Apple Health is connected to another device. Manage the connection in Settings.",
  idle: null,
  paused: "Apple Health imports are paused. Resume in Settings.",
  synced: null,
} satisfies Record<Awaited<ReturnType<typeof syncAppleHealth>>, string | null>;

export interface AppleHealthImportOperations<View> {
  read: (context: ImportContext) => Promise<View>;
  streams: readonly HealthStream[];
}

export const useAppleHealthImport = <View>(
  accountId: string,
  onAuthenticationRequired: () => void,
  operations: AppleHealthImportOperations<View>
) => {
  const [view, setView] = useState<View | null>(null);
  const [connectionNotice, setConnectionNotice] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [failed, setFailed] = useState(false);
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
      setImporting(action === "import");

      try {
        const context = await openHealthSession(accountId, signal);
        const { assertCurrent } = context;
        const current = await operations.read(context);
        await assertCurrent();
        setView(current);

        const sync = await syncAppleHealth(context, operations.streams, action);
        await assertCurrent();
        setConnectionNotice(connectionNotices[sync]);

        if (sync === "synced") {
          const updated = await operations.read(context);
          await assertCurrent();
          setView(updated);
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

  return { connectionNotice, failed, importing, run, view };
};
