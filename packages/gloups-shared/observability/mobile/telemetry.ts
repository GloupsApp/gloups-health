import { mobileTelemetryEventSchema } from "@gloups/shared/contracts";
import type { MobileTelemetryEvent } from "@gloups/shared/contracts";
import { AppState, Platform } from "react-native";

import { telemetryNow } from "./telemetry-clock";
import { createObservedFetch } from "./telemetry-fetch";
import { createTelemetryQueue } from "./telemetry-queue";

type Operation = MobileTelemetryEvent["operation"];

type Outcome = MobileTelemetryEvent["outcome"];

type EventName = MobileTelemetryEvent["name"];

export interface MobileTelemetryOptions {
  apiUrl?: string | undefined;
  enabled: boolean;
  release: string;
}

export const createMobileTelemetry = ({
  apiUrl,
  enabled,
  release,
}: MobileTelemetryOptions) => {
  const startedAt = telemetryNow();

  const queue =
    apiUrl && enabled
      ? createTelemetryQueue({
          endpoint: `${new URL(apiUrl).origin}/api/telemetry/mobile`,
          fetch: (input, init) => fetch(input, init),
        })
      : undefined;

  const telemetry = (
    name: EventName,
    operation: Operation,
    outcome: Outcome,
    durationMs?: number,
    requestId?: string,
    count?: number
  ) => {
    try {
      const parsed = mobileTelemetryEventSchema.safeParse({
        count,
        durationMs:
          durationMs === undefined
            ? undefined
            : Math.max(0, Math.min(300_000, Math.round(durationMs))),
        name,
        operation,
        outcome,
        platform: Platform.OS,
        release,
        requestId,
        timestamp: new Date().toISOString(),
      });

      if (parsed.success) {
        queue?.enqueue(parsed.data);
      }
    } catch {
      // No telemetry failure may change application behavior.
    }
  };

  const observedFetch = createObservedFetch({
    fetch: (input, init) => fetch(input, init),
    origin: new URL(apiUrl ?? "https://invalid.example").origin,
    record: telemetry,
  });

  interface NativeErrorUtils {
    getGlobalHandler: () => (error: Error, fatal?: boolean) => void;
    setGlobalHandler: (
      handler: (error: Error, fatal?: boolean) => void
    ) => void;
  }

  let installed = false;

  const startTelemetry = () => {
    if (installed || !queue) {
      return () => {
        // Nothing was installed.
      };
    }

    installed = true;

    const frame = requestAnimationFrame(() => {
      telemetry("startup", "app_start", "success", telemetryNow() - startedAt);
    });

    let previous = telemetryNow();
    let reportedDrops = 0;
    let active = AppState.currentState === "active";

    const subscription = AppState.addEventListener("change", (state) => {
      active = state === "active";
      previous = telemetryNow();
      void queue.flush();
    });

    const interval = setInterval(() => {
      const current = telemetryNow();
      const lag = current - previous - 1000;
      previous = current;
      const lost = Math.min(10_000, queue.stats().dropped - reportedDrops);

      if (lost > 0 && queue.canEnqueue() && !queue.stats().sending) {
        reportedDrops += lost;
        telemetry(
          "queue_dropped",
          "queue",
          "dropped",
          undefined,
          undefined,
          lost
        );
      }

      // Only collect slow foreground JavaScript turns, at most once per second.
      if (active && lag > 250) {
        telemetry("startup", "event_loop", "success", lag);
      }
    }, 1000);

    // SAFETY: React Native owns this optional global; we only wrap and restore its documented error handler.
    const errorUtils = (
      globalThis as typeof globalThis & { ErrorUtils?: NativeErrorUtils }
    ).ErrorUtils;

    const original = errorUtils?.getGlobalHandler();

    const handler = (error: Error, fatal?: boolean) => {
      telemetry("js_error", "unhandled_js", "error");
      void queue?.flush();
      original?.(error, fatal);
    };

    if (original) {
      errorUtils?.setGlobalHandler(handler);
    }

    return () => {
      installed = false;
      cancelAnimationFrame(frame);
      clearInterval(interval);
      subscription.remove();

      if (original && errorUtils?.getGlobalHandler() === handler) {
        errorUtils.setGlobalHandler(original);
      }
    };
  };

  const flushTelemetry = () => {
    void queue?.flush();
  };

  return { flushTelemetry, observedFetch, startTelemetry, telemetry };
};
