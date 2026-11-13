import Constants from "expo-constants";
import { Platform } from "react-native";

import { createTelemetry, httpOutcome } from "./events";

const apiUrl = Constants.expoConfig?.extra?.apiUrl as string | undefined;

export const enabled =
  !__DEV__ &&
  apiUrl !== undefined &&
  (Platform.OS === "ios" || Platform.OS === "android");

export const telemetry = createTelemetry({
  platform: Platform.OS === "android" ? "android" : "ios",
  release: (Constants.expoConfig?.version ?? "unknown")
    .replaceAll(/[^A-Za-z0-9._+-]/gu, "-")
    .slice(0, 64),
  send: async (body) => {
    const response = await fetch(`${apiUrl}/api/telemetry/mobile`, {
      body,
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    // A refused batch would be refused again, so it is let go.
    return response.status < 500;
  },
});

/** Counts an answer from the API by its class, with neither path nor status. */
export function trackHttp(
  status: number | "network_error",
  durationMs: number
) {
  if (!enabled) {
    return;
  }
  const outcome = status === "network_error" ? status : httpOutcome(status);
  telemetry.track({ name: "http", operation: "api", outcome }, durationMs);
}

interface ErrorHandling {
  getGlobalHandler(): (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler(handler: (error: unknown, isFatal?: boolean) => void): void;
}

/** Keeps the app's own handler: this only counts the error, and says nothing of it. */
export function countUncaughtErrors() {
  const { ErrorUtils } = globalThis as unknown as {
    ErrorUtils?: ErrorHandling;
  };

  if (ErrorUtils === undefined) {
    return;
  }
  const previous = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error, isFatal) => {
    telemetry.track({
      name: "js_error",
      operation: "unhandled_js",
      outcome: "error",
    });
    void telemetry.flush();
    previous(error, isFatal);
  });
}
