import { NativeMetro } from "@effect/ui-native/node";
import SentryMetro from "@sentry/react-native/metro.js";
import ExpoMetro from "expo/metro-config";

// A release is pre-bundled with Vite, which tree-shakes `effect`.
export default NativeMetro.withEffectUi(
  ExpoMetro.getDefaultConfig(import.meta.dirname, {
    // Puts in a bundle the id of its source map, for the crash reports. The
    // rest of Sentry's own config is for its JavaScript, which the app has not.
    unstable_beforeAssetSerializationPlugins: [
      SentryMetro.unstableBeforeAssetSerializationDebugIdPlugin,
    ],
  })
);
