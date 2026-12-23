import Constants from "expo-constants";
import { Platform } from "react-native";

import { createTelemetry, httpOutcome } from "./events";

// app.json sets it as a string; `extra` is typed as anything.
const apiUrl: string | undefined = Constants.expoConfig?.extra?.apiUrl;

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
export const trackHttp = (
  status: number | "network_error",
  durationMs: number
) => {
  if (!enabled) {
    return;
  }

  const outcome = status === "network_error" ? status : httpOutcome(status);
  telemetry.track({ name: "http", operation: "api", outcome }, durationMs);
};

/** Keeps the app's own handler: this only counts the error, and says nothing of it. */
/** React Native declares the global as always there; a test runtime may lack it. */
const hasErrorUtils = (
  scope: typeof globalThis
): scope is typeof globalThis & { ErrorUtils: typeof ErrorUtils } =>
  "ErrorUtils" in scope && scope.ErrorUtils !== undefined;

export const countUncaughtErrors = () => {
  const scope = globalThis;

  if (!hasErrorUtils(scope)) {
    return;
  }

  const handlers = scope.ErrorUtils;
  const previous = handlers.getGlobalHandler();

  handlers.setGlobalHandler((failure, isFatal) => {
    telemetry.track({
      name: "js_error",
      operation: "unhandled_js",
      outcome: "error",
    });
    void telemetry.flush();
    previous(failure, isFatal);
  });
};
