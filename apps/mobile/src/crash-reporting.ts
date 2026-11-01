import { mobileRelease } from "@gloups/mobile-observability";
import { createCrashReporting } from "@gloups/mobile-observability/crashes";
import Constants from "expo-constants";

export const { captureRenderError } = createCrashReporting({
  dsn: process.env.EXPO_PUBLIC_CRASH_DSN,
  enabled: !__DEV__,
  release: mobileRelease(
    process.env.EXPO_PUBLIC_RELEASE,
    Constants.expoConfig?.version
  ),
});
