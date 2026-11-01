import * as Sentry from "@sentry/react-native";
import Constants from "expo-constants";

import { sanitizeCrashEvent } from "./crash-privacy";
import { mobileRelease } from "./mobile-release";

const dsn = process.env.EXPO_PUBLIC_CRASH_DSN;

if (dsn && !__DEV__) {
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
    enableMemoryIntrospection: false,
    enableNativeNagger: false,
    enableNetworkBreadcrumbs: false,
    environment: "production",
    integrations: (defaults) =>
      defaults.filter((integration) =>
        [
          "ReactNativeErrorHandlers",
          "NativeLinkedErrors",
          "InboundFilters",
          "Dedupe",
          "Release",
          "EventOrigin",
          "SdkInfo",
          "RewriteFrames",
          "DebugMeta",
        ].includes(integration.name)
      ),
    maxBreadcrumbs: 0,
    maxCacheItems: 20,
    maxQueueSize: 10,
    release: mobileRelease(
      process.env.EXPO_PUBLIC_RELEASE,
      Constants.expoConfig?.version
    ),
    sendClientReports: false,
    sendDefaultPii: false,
  });
}

export const captureRenderError = (error: Error) => {
  if (dsn && !__DEV__) {
    Sentry.captureException(error);
  }
};
