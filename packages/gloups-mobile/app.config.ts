import { mobileRelease } from "@gloups/shared/observability/mobile/release";
import type { ConfigContext, ExpoConfig } from "expo/config";

const appConfig = ({ config }: ConfigContext): ExpoConfig => {
  const crashDsn = process.env["EXPO_PUBLIC_CRASH_DSN"];
  const plugins = [...(config.plugins ?? [])];

  if (crashDsn) {
    plugins.push([
      "@gloups/shared/observability/mobile/expo",
      {
        artifactServer: process.env["SENTRY_URL"],
        dsn: crashDsn,
        organization: process.env["SENTRY_ORG"],
        project: process.env["SENTRY_PROJECT"],
        release: mobileRelease(
          process.env["EXPO_PUBLIC_RELEASE"],
          config.version
        ),
      },
    ]);
  }

  return {
    ...config,
    ...(process.env["GLOUPS_ENABLE_APPLE_HEALTH"] === "true" && {
      ios: {
        ...config.ios,
        entitlements: {
          ...config.ios?.entitlements,
          "com.apple.developer.healthkit": true,
        },
        infoPlist: {
          ...config.ios?.infoPlist,
          NSHealthShareUsageDescription:
            "Gloups reads sleep, movement, and workouts from Apple Health when you choose to import them for Today.",
        },
      },
    }),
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
