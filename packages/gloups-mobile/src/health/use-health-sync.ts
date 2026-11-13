import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { lastSyncedAt, syncHealth } from "./auto-sync";
import { getHealthBridge } from "./bridge";

/** A workout writes samples by the dozen: one read a minute is plenty to follow it. */
const LIVE_THROTTLE_MS = 60 * 1000;

/**
 * Keeps today's budget honest without anyone asking: the watch is read when
 * the app opens, each time it comes back to the front, and as movement lands
 * in Health while it is open. Returns when Health was last read.
 */
export const useHealthSync = (onSynced: () => void): Date | null => {
  const [readAt, setReadAt] = useState<Date | null>(null);

  useEffect(() => {
    let lastLive = 0;

    const read = async (force: boolean) => {
      const outcome = await syncHealth({ force });

      if (
        outcome?.status === "synced" &&
        (outcome.daysWritten > 0 || outcome.weightsWritten > 0)
      ) {
        onSynced();
      }

      const at = await lastSyncedAt();

      setReadAt((previous) =>
        previous?.getTime() === at?.getTime() ? previous : at
      );
    };

    const run = (force: boolean) => {
      read(force).catch(() => {
        // The next foreground or Health change tries again.
      });
    };

    const bridge = getHealthBridge();
    let unwatch: (() => void) | null = null;

    const watch = () => {
      unwatch?.();
      // HealthKit calls an observer once as it is set up, with nothing new:
      // that call would bypass the quiet period on every return to the app.
      let primed = false;
      unwatch =
        bridge?.watchActivity(() => {
          if (!primed) {
            primed = true;

            return;
          }

          if (Date.now() - lastLive < LIVE_THROTTLE_MS) {
            return;
          }

          lastLive = Date.now();
          run(true);
        }) ?? null;
    };

    run(false);
    watch();

    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        run(false);
        watch();
      } else {
        unwatch?.();
        unwatch = null;
      }
    });

    return () => {
      subscription.remove();
      unwatch?.();
    };
  }, [onSynced]);

  return readAt;
};
