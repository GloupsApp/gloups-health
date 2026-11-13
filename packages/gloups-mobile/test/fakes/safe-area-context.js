// No window to measure in a test renderer, and every screen asks for insets.
// The deep path is the real library, which the module mapper leaves alone.
export * from "react-native-safe-area-context/lib/commonjs/index";

export const useSafeAreaInsets = () => ({
  bottom: 34,
  left: 0,
  right: 0,
  top: 47,
});
