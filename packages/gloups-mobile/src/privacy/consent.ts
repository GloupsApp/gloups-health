import AsyncStorage from "@react-native-async-storage/async-storage";

import { apiFetch } from "@/api/client";

const CONSENT_KEY = "gloups.consent.health";

/** Raise this when what the person agrees to changes, so everyone is asked again. */
export const CONSENT_VERSION = 2;

/** The phone's copy, so a background sync can answer without the network. */
export async function hasHealthConsent(): Promise<boolean> {
  const stored = await AsyncStorage.getItem(CONSENT_KEY).catch(() => null);

  return stored === String(CONSENT_VERSION);
}

export async function rememberHealthConsent(): Promise<void> {
  await AsyncStorage.setItem(CONSENT_KEY, String(CONSENT_VERSION));
}

/** The server holds the record. Erasing everything removes it with the account. */
export async function recordHealthConsent(): Promise<void> {
  await apiFetch("/me/health-consent", {
    body: JSON.stringify({ version: CONSENT_VERSION }),
    method: "PUT",
  });
  await rememberHealthConsent();
}
