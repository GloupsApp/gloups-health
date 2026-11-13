import AsyncStorage from "@react-native-async-storage/async-storage";

import { apiFetch } from "@/api/client";

const CONSENT_KEY = "gloups.consent.health";

/** Raise this when what the person agrees to changes, so everyone is asked again. */
export const CONSENT_VERSION = 2;

/** How the consent record reaches the server. Tests pass their own. */
export type SendConsent = (path: string, init: RequestInit) => Promise<void>;

/** The phone's copy, so a background sync can answer without the network. */
export const hasHealthConsent = async (): Promise<boolean> => {
  const stored = await AsyncStorage.getItem(CONSENT_KEY).catch(() => null);

  return stored === String(CONSENT_VERSION);
};

export const rememberHealthConsent = async (): Promise<void> => {
  await AsyncStorage.setItem(CONSENT_KEY, String(CONSENT_VERSION));
};

/** The server holds the record. Erasing everything removes it with the account. */
export const recordHealthConsent = async (
  send: SendConsent = apiFetch
): Promise<void> => {
  await send("/me/health-consent", {
    body: JSON.stringify({ version: CONSENT_VERSION }),
    method: "PUT",
  });
  await rememberHealthConsent();
};
