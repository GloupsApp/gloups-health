import type { ConfigContext, ExpoConfig } from "expo/config";

const appConfig = ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Gloups",
  platforms:
    process.env["STORYBOOK_ENABLED"] === "true"
      ? ["ios", "android", "web"]
      : ["ios", "android"],
  slug: "gloups-health",
});

export default appConfig;
