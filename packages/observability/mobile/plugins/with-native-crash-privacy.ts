import { readFileSync } from "node:fs";

import {
  withAppBuildGradle,
  withAppDelegate,
  withMainApplication,
  withPlugins,
  withXcodeProject,
} from "expo/config-plugins";
import type { ConfigPlugin } from "expo/config-plugins";

export const injectCrashPrivacy = (
  source: string,
  language: "swift" | "kt"
) => {
  const initialization = readFileSync(
    new URL(`native-crash-privacy.${language}`, import.meta.url),
    "utf-8"
  );

  const previous =
    /\/\/ gloups-crash-privacy:start[\s\S]*?\/\/ gloups-crash-privacy:end/u;

  if (previous.test(source)) {
    return source.replace(previous, initialization.trim());
  }

  const anchor =
    language === "kt"
      ? /super\.onCreate\(\)/u
      : /func application\([^)]*didFinishLaunchingWithOptions[^)]*\) -> Bool \{/su;

  if (!anchor.test(source)) {
    throw new Error(
      "Review the native startup template before enabling crash reporting"
    );
  }

  const updated = source.replace(
    anchor,
    (match) => `${match}\n${initialization}\n`
  );

  return language === "swift"
    ? `import Sentry\nimport RNSentry\n${updated}`
    : updated;
};

const withNativeCrashPrivacy: ConfigPlugin = (config) => {
  const symbols = withAppBuildGradle(config, (gradle) => {
    const source = gradle.modResults.contents;

    if (!source.includes("debugSymbolLevel 'FULL'")) {
      if (!/release\s*\{/u.test(source)) {
        throw new Error(
          "Review the Android release template before staging native debug symbols"
        );
      }

      gradle.modResults.contents = source.replace(
        /release\s*\{/u,
        "$&\n            ndk { debugSymbolLevel 'FULL' }"
      );
    }

    return gradle;
  });

  const android = withMainApplication(symbols, (application) => {
    if (application.modResults.language !== "kt") {
      throw new Error(
        "The crash privacy callback requires the Kotlin application template"
      );
    }

    application.modResults.contents = injectCrashPrivacy(
      application.modResults.contents,
      "kt"
    );

    return application;
  });

  const recordedSymbols = withXcodeProject(android, (project) => {
    const name = "Record Gloups crash symbol path";

    const script = [
      "set -eu",
      'case "$CONFIGURATION" in *Debug*) exit 0 ;; esac',
      'artifact_dir="$PROJECT_DIR/../observability-artifacts/ios"',
      'mkdir -p "$artifact_dir"',
      'printf "%s\\n" "$DWARF_DSYM_FOLDER_PATH/$DWARF_DSYM_FILE_NAME" > "$artifact_dir/dsym-path.txt"',
    ].join("\n");

    const existing = project.modResults.pbxItemByComment(
      name,
      "PBXShellScriptBuildPhase"
    );

    if (existing) {
      existing.shellScript = JSON.stringify(script);
    } else {
      project.modResults.addBuildPhase(
        [],
        "PBXShellScriptBuildPhase",
        name,
        null,
        { shellPath: "/bin/sh", shellScript: script }
      );
    }

    return project;
  });

  return withAppDelegate(recordedSymbols, (delegate) => {
    if (delegate.modResults.language !== "swift") {
      throw new Error(
        "The crash privacy callback requires the Swift application template"
      );
    }

    delegate.modResults.contents = injectCrashPrivacy(
      delegate.modResults.contents,
      "swift"
    );

    return delegate;
  });
};

export interface MobileObservabilityPluginOptions {
  artifactServer?: string | undefined;
  dsn: string;
  organization?: string | undefined;
  project?: string | undefined;
  release: string;
}

const validateCrashDsn = (dsn: string) => {
  const parsed = new URL(dsn);

  if (
    parsed.protocol !== "https:" ||
    !parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    !/^\/api\/telemetry\/crashes\/\d+$/u.test(parsed.pathname)
  ) {
    throw new Error(
      "The crash DSN must be a public-key HTTPS DSN for the self-hosted crash project"
    );
  }
};

const validateArtifactServer = (artifactServer: string | undefined) => {
  if (!artifactServer) {
    throw new Error(
      "The artifact server must identify the private self-hosted artifact upload service"
    );
  }

  const parsed = new URL(artifactServer);

  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(
    parsed.hostname
  );

  if (
    (parsed.protocol !== "https:" &&
      !(loopback && parsed.protocol === "http:")) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(
      "The artifact server must use HTTPS or a local SSH-forwarded HTTP service without credentials"
    );
  }

  return artifactServer;
};

const withMobileObservability: ConfigPlugin<
  MobileObservabilityPluginOptions
> = (
  config,
  { artifactServer, dsn, organization = "gloups", project = "mobile", release }
) => {
  validateCrashDsn(dsn);
  const url = validateArtifactServer(artifactServer);

  return withPlugins(config, [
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
          dsn,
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
          release,
          replaysOnErrorSampleRate: 0,
          replaysSessionSampleRate: 0,
          sendClientReports: false,
          sendDefaultPii: false,
          spotlight: false,
        },
        organization,
        project,
        url,
        useNativeInit: false,
      },
    ],
    withNativeCrashPrivacy,
  ]);
};

export default withMobileObservability;
