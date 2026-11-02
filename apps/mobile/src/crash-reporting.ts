import { mobileRelease } from "@gloups/observability/mobile";
import { createCrashReporting } from "@gloups/observability/mobile/crashes";
import Constants from "expo-constants";

export const { captureRenderError } = createCrashReporting({
  dsn: process.env.EXPO_PUBLIC_CRASH_DSN,
  enabled: !__DEV__,
  release: mobileRelease(
    process.env.EXPO_PUBLIC_RELEASE,
    Constants.expoConfig?.version
  ),
});
