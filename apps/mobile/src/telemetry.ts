import { mobileRelease } from "@gloups/mobile-observability";
import { createMobileTelemetry } from "@gloups/mobile-observability/telemetry";
import Constants from "expo-constants";

export { telemetryOutcome } from "@gloups/mobile-observability";

export const { flushTelemetry, observedFetch, startTelemetry, telemetry } =
  createMobileTelemetry({
    apiUrl: process.env.EXPO_PUBLIC_API_URL,
    enabled: !__DEV__ && process.env.EXPO_PUBLIC_TELEMETRY_ENABLED !== "false",
    release: mobileRelease(
      process.env.EXPO_PUBLIC_RELEASE,
      Constants.expoConfig?.version
    ),
  });
