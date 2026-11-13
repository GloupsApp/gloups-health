import { useSegments } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

import { screenOf } from "./events";
import { countUncaughtErrors, enabled, telemetry } from "./index";

const FLUSH_EVERY_MS = 30_000;
const startedAt = Date.now();

/** Mounted once, at the root: reports the start, each screen, and sends the queue. */
export const useTelemetry = () => {
  const segments = useSegments();
  const screen = screenOf(segments);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    telemetry.track(
      { name: "startup", operation: "app_start", outcome: "success" },
      Date.now() - startedAt
    );
    countUncaughtErrors();

    const timer = setInterval(() => {
      void telemetry.flush();
    }, FLUSH_EVERY_MS);

    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        void telemetry.flush();
      }
    });

    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (enabled) {
      telemetry.track({
        name: "screen",
        operation: screen,
        outcome: "success",
      });
    }
  }, [screen]);
};
