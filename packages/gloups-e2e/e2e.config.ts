import { mobile } from "@e2e-dev/mobile";
import type { E2EConfig } from "e2e";

export default {
  targets: [
    {
      app: { bundleId: "app.gloups.health" },
      engine: mobile({ device: "iPhone 17", platform: "ios" }),
      name: "ios",
    },
    {
      app: {
        appPath:
          "../gloups-mobile/android/app/build/outputs/apk/release/app-release.apk",
        bundleId: "app.gloups.health",
      },
      engine: mobile({ device: "Medium Phone", platform: "android" }),
      name: "android",
    },
  ],
  workers: 1,
} satisfies E2EConfig;
