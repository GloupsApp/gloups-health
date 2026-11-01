import { mobileRelease } from "@gloups/mobile-observability";
import Constants from "expo-constants";
import { Platform } from "react-native";

import { createProductAnalytics } from "./product-analytics-runtime";

export type { ProductScreen } from "./product-analytics-privacy";

const analytics = createProductAnalytics({
  enabled: !__DEV__,
  environment: "production",
  host: process.env.EXPO_PUBLIC_POSTHOG_HOST,
  platform: Platform.OS,
  release: mobileRelease(
    process.env.EXPO_PUBLIC_RELEASE,
    Constants.expoConfig?.version
  ),
  token: process.env.EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN,
});

export const captureProductScreen = analytics.captureScreen;
export const flushProductAnalytics = analytics.flush;
