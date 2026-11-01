import { mobileRelease } from "@gloups/mobile-observability/release";
import type { ConfigContext, ExpoConfig } from "expo/config";

const appConfig = ({ config }: ConfigContext): ExpoConfig => {
  const crashDsn = process.env["EXPO_PUBLIC_CRASH_DSN"];
  const plugins = [...(config.plugins ?? [])];

  if (crashDsn) {
    plugins.push([
      "@gloups/mobile-observability/expo",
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
