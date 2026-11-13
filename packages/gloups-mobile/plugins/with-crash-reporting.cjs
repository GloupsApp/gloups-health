const { readFileSync } = require("node:fs");
const path = require("node:path");

const {
  withAppBuildGradle,
  withAppDelegate,
  withMainApplication,
  withPlugins,
} = require("expo/config-plugins");

/** Nothing happens without a key, so development builds carry no crash reporting. */
const DSN_PATH = /^\/api\/telemetry\/crashes\/\d+$/u;

const injectCrashPrivacy = (source, language) => {
  const initialization = readFileSync(
    path.join(__dirname, "crash", `native-crash-privacy.${language}`),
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

const withNativeCrashPrivacy = (config) => {
  const symbols = withAppBuildGradle(config, (gradle) => {
    const source = gradle.modResults.contents;

    if (!source.includes("debugSymbolLevel 'FULL'")) {
      if (!/release\s*\{/u.test(source)) {
        throw new Error("Review the Android release template");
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
      throw new Error("Crash privacy needs the Kotlin template");
    }

    application.modResults.contents = injectCrashPrivacy(
      application.modResults.contents,
      "kt"
    );

    return application;
  });

  return withAppDelegate(android, (delegate) => {
    if (delegate.modResults.language !== "swift") {
      throw new Error("Crash privacy needs the Swift template");
    }

    delegate.modResults.contents = injectCrashPrivacy(
      delegate.modResults.contents,
      "swift"
    );

    return delegate;
  });
};

const validate = (dsn) => {
  const parsed = new URL(dsn);
  const local = ["127.0.0.1", "localhost"].includes(parsed.hostname);

  const secure =
    parsed.protocol === "https:" || (local && parsed.protocol === "http:");

  if (
    !secure ||
    !parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error("The crash DSN must be a public-key DSN");
  }

  if (!local && !DSN_PATH.test(parsed.pathname)) {
    throw new Error("The crash DSN must use the crash ingest path");
  }
};

module.exports = function withCrashReporting(config) {
  const dsn = process.env.EXPO_PUBLIC_CRASH_DSN;

  if (!dsn) {
    return config;
  }

  validate(dsn);

  return withPlugins(config, [
    [
      "@sentry/react-native/expo",
      {
        options: {
          attachScreenshot: false,
          attachViewHierarchy: false,
          dsn,
          enableAutoPerformanceTracing: false,
          enableAutoSessionTracking: false,
          enableLogs: false,
          enableMemoryIntrospection: false,
          environment: "production",
          maxBreadcrumbs: 0,
          maxCacheItems: 20,
          maxQueueSize: 10,
          replaysOnErrorSampleRate: 0,
          replaysSessionSampleRate: 0,
          sendClientReports: false,
          sendDefaultPii: false,
          spotlight: false,
        },
        organization: "gloups",
        project: "mobile",
        url: process.env.SENTRY_URL ?? "http://localhost:3180/",
        useNativeInit: false,
      },
    ],
    withNativeCrashPrivacy,
  ]);
};

module.exports.injectCrashPrivacy = injectCrashPrivacy;
