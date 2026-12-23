import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * The top padding of a screen presented as a sheet. On iOS the sheet already
 * sits below the status bar, but the insets still report the notch, and adding
 * them again leaves an empty band above the header. Elsewhere the sheet fills
 * the window and the inset is real.
 */
export const useSheetTop = (): number => {
  const insets = useSafeAreaInsets();

  return Platform.OS === "ios" ? 14 : insets.top + 12;
};
