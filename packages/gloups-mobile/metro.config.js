import { NativeMetro } from "@effect/ui-native/node";
import ExpoMetro from "expo/metro-config";

// A release is pre-bundled with Vite, which tree-shakes `effect`.
export default NativeMetro.withEffectUi(
  ExpoMetro.getDefaultConfig(import.meta.dirname)
);
