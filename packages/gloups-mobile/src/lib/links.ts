import { Alert, Linking } from "react-native";

export const PRIVACY_URL = "https://gloups.app/privacy";

/** Apple's standard licence, which applies when an app publishes no terms of its own. */
export const TERMS_URL =
  "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/";

/** The address the privacy page gives. */
export const CONTACT_EMAIL = "hello@gloups.app";

/**
 * Opens a link without ever leaving a rejection behind. iOS refuses a mailto:
 * link on a phone with no mail app, and the system's settings can refuse too;
 * an unhandled refusal reaches the crash reports as EUNSPECIFIED and the tap
 * does nothing. When it fails, `fallback` runs instead, so the person still
 * gets what they came for, an address to copy for instance.
 */
export const openLink = (url: string, fallback?: () => void): void => {
  Linking.openURL(url).catch(() => fallback?.());
};

/** The same guard for the app's page in the system settings. */
export const openAppSettings = (): void => {
  Linking.openSettings().catch(() => null);
};

/** Writes to us, or shows the address when the phone has nowhere to write from. */
export const writeTo = (address: string, title: string): void => {
  openLink(`mailto:${address}`, () => Alert.alert(title, address));
};
