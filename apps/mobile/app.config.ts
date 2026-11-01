import type { ConfigContext, ExpoConfig } from "expo/config";

import { mobileRelease } from "./src/mobile-release.ts";

const validateCrashDsn = (crashDsn: string) => {
  const parsed = new URL(crashDsn);

  if (
    parsed.protocol !== "https:" ||
    !parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    !/^\/api\/telemetry\/crashes\/\d+$/u.test(parsed.pathname)
  ) {
    throw new Error(
      "EXPO_PUBLIC_CRASH_DSN must be a public-key HTTPS DSN for the self-hosted crash project"
    );
  }
};

const crashArtifactServer = () => {
  const artifactServer = process.env["SENTRY_URL"];

  if (!artifactServer) {
    throw new Error(
      "SENTRY_URL must identify the private self-hosted artifact upload service"
    );
  }

  const parsedArtifactServer = new URL(artifactServer);

  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(
    parsedArtifactServer.hostname
  );

  if (
    (parsedArtifactServer.protocol !== "https:" &&
      !(loopback && parsedArtifactServer.protocol === "http:")) ||
    parsedArtifactServer.username ||
    parsedArtifactServer.password ||
    parsedArtifactServer.search ||
    parsedArtifactServer.hash
  ) {
    throw new Error(
      "SENTRY_URL must use HTTPS or a local SSH-forwarded HTTP service without credentials"
    );
  }

  return artifactServer;
};

const appConfig = ({ config }: ConfigContext): ExpoConfig => {
  const crashDsn = process.env["EXPO_PUBLIC_CRASH_DSN"];
  const plugins = [...(config.plugins ?? [])];

  if (crashDsn) {
    validateCrashDsn(crashDsn);
    const artifactServer = crashArtifactServer();

    plugins.push(
      [
        "@sentry/react-native/expo",
        {
          experimental_android: {
            autoUploadNativeSymbols: true,
            autoUploadProguardMapping: true,
            enableAndroidGradlePlugin: true,
            includeNativeSources: false,
            includeProguardMapping: true,
            includeSourceContext: false,
            uploadNativeSymbols: true,
          },
          options: {
            attachScreenshot: false,
            attachViewHierarchy: false,
            dsn: crashDsn,
            enableActivityLifecycleBreadcrumbs: false,
            enableAppComponentBreadcrumbs: false,
            enableAppLifecycleBreadcrumbs: false,
            enableAutoBreadcrumbTracking: false,
            enableAutoPerformanceTracing: false,
            enableAutoSessionTracking: false,
            enableLogs: false,
            enableMemoryIntrospection: false,
            enableMetricKit: false,
            enableMetricKitRawPayload: false,
            enableNetworkBreadcrumbs: false,
            enableNetworkEventBreadcrumbs: false,
            enableSystemEventBreadcrumbs: false,
            environment: "production",
            maxBreadcrumbs: 0,
            maxCacheItems: 20,
            maxQueueSize: 10,
            release: mobileRelease(
              process.env["EXPO_PUBLIC_RELEASE"],
              config.version
            ),
            replaysOnErrorSampleRate: 0,
            replaysSessionSampleRate: 0,
            sendClientReports: false,
            sendDefaultPii: false,
            spotlight: false,
          },
          organization: process.env["SENTRY_ORG"] ?? "gloups",
          project: process.env["SENTRY_PROJECT"] ?? "mobile",
          url: artifactServer,
          useNativeInit: false,
        },
      ],
      "./plugins/with-native-crash-privacy.ts"
    );
  }

  return {
    ...config,
    name: "Gloups",
    platforms:
      process.env["STORYBOOK_ENABLED"] === "true"
        ? ["ios", "android", "web"]
        : ["ios", "android"],
    plugins,
    slug: config.slug ?? "gloups",
  };
};

export default appConfig;
