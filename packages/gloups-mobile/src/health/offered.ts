import { Platform } from "react-native";

/**
 * Whether this phone has a health store Gloups can connect. Android ships
 * without Health Connect for now, so nothing there may offer to connect one:
 * no settings entry, no onboarding card, no "read again" button.
 */
export function healthStoreOffered(): boolean {
  return Platform.OS === "ios";
}
