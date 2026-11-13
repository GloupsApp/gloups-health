import * as Sentry from "@sentry/react-native";
import Constants from "expo-constants";

import { sanitizeCrashEvent } from "./crash-privacy";

const KEPT_INTEGRATIONS = new Set([
  "DebugMeta",
  "Dedupe",
  "EventOrigin",
  "InboundFilters",
  "NativeLinkedErrors",
  "ReactNativeErrorHandlers",
  "Release",
  "RewriteFrames",
  "SdkInfo",
]);

/**
 * Crash reports go to our own GlitchTip, and only in a release build with a key.
 * No screenshots, breadcrumbs, or sessions: on this app a screen is health data.
 */
export const startCrashReporting = () => {
  const dsn = process.env.EXPO_PUBLIC_CRASH_DSN;

  if (__DEV__ || !dsn) {
    return;
  }

  Sentry.init({
    attachScreenshot: false,
    attachViewHierarchy: false,
    autoInitializeNativeSdk: false,
    beforeBreadcrumb: () => null,
    beforeSend: sanitizeCrashEvent,
    dsn,
    enableAutoPerformanceTracing: false,
    enableAutoSessionTracking: false,
    enableCaptureFailedRequests: false,
    enableLogs: false,
    enableNativeNagger: false,
    environment: "production",
    integrations: (defaults) =>
      defaults.filter((integration) => KEPT_INTEGRATIONS.has(integration.name)),
    maxBreadcrumbs: 0,
    maxCacheItems: 20,
    maxQueueSize: 10,
    release: `gloups-mobile.${Constants.expoConfig?.version ?? "unknown"}`,
    sendClientReports: false,
    sendDefaultPii: false,
  });
};
