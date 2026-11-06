import AsyncStorage from '@react-native-async-storage/async-storage';

const CONSENT_KEY = 'gloups.consent.health';
/** Raise this when what the person agrees to changes, so everyone is asked again. */
const CONSENT_VERSION = 1;

export async function hasHealthConsent(): Promise<boolean> {
  const stored = await AsyncStorage.getItem(CONSENT_KEY).catch(() => null);
  if (stored === null) return false;
  try {
    return (JSON.parse(stored) as { version?: number }).version === CONSENT_VERSION;
  } catch {
    return false;
  }
}

/** Erasing everything clears storage, so withdrawing consent needs no code of its own. */
export async function recordHealthConsent(): Promise<void> {
  await AsyncStorage.setItem(CONSENT_KEY, JSON.stringify({ version: CONSENT_VERSION, at: new Date().toISOString() }));
}
