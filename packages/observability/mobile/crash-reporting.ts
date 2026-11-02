import * as Sentry from "@sentry/react-native";

import { sanitizeCrashEvent } from "./crash-privacy";

export interface CrashReportingOptions {
  dsn?: string | undefined;
  enabled: boolean;
  release: string;
}

export const createCrashReporting = ({
  dsn,
  enabled,
  release,
}: CrashReportingOptions) => {
  if (dsn && enabled) {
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
      release,
      sendClientReports: false,
      sendDefaultPii: false,
    });
  }

  const captureRenderError = (error: Error) => {
    if (dsn && enabled) {
      Sentry.captureException(error);
    }
  };

  return { captureRenderError };
};
