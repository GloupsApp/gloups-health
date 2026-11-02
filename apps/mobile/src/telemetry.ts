import { mobileRelease } from "@gloups/observability/mobile";
import { createMobileTelemetry } from "@gloups/observability/mobile/telemetry";
import Constants from "expo-constants";

export { telemetryOutcome } from "@gloups/observability/mobile";

export const { flushTelemetry, observedFetch, startTelemetry, telemetry } =
  createMobileTelemetry({
    apiUrl: process.env.EXPO_PUBLIC_API_URL,
    enabled: !__DEV__ && process.env.EXPO_PUBLIC_TELEMETRY_ENABLED !== "false",
    release: mobileRelease(
      process.env.EXPO_PUBLIC_RELEASE,
      Constants.expoConfig?.version
    ),
  });
