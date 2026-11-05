import * as SecureStore from 'expo-secure-store';

const INSTALLATION_KEY = 'gloups.installationId';
const ACCESS_KEY = 'gloups.accessToken';
const REFRESH_KEY = 'gloups.refreshToken';

const HEX = '0123456789abcdef';

let creating: Promise<string> | null = null;

/** The access token in hand, so a request does not wait on the keychain. */
let accessInMemory: string | null = null;

function randomHex(length: number): string {
  const bytes = new Uint8Array(length);
  // Hermes ships no crypto: Math.random stands in where no polyfill installed it.
  if (typeof globalThis.crypto?.getRandomValues === 'function') globalThis.crypto.getRandomValues(bytes);
  else for (let index = 0; index < length; index += 1) bytes[index] = Math.floor(Math.random() * 256);

  let hex = '';
  for (const byte of bytes) hex += HEX[byte & 15];
  return hex;
}

/**
 * The app fires several requests at once on launch. Without this, each one
 * finds an empty store and mints its own identity, and one person ends up with
 * several accounts.
 */
export async function getOrCreateInstallationId(): Promise<string> {
  if (creating !== null) return creating;

  creating = (async () => {
    const existing = await SecureStore.getItemAsync(INSTALLATION_KEY);
    if (existing) return existing;

    const id = randomHex(32);
    await SecureStore.setItemAsync(INSTALLATION_KEY, id);
    return id;
  })();

  try {
    return await creating;
  } finally {
    creating = null;
  }
}

/** The keychain is read on a cold start only; every later request uses memory. */
export async function readAccessToken(): Promise<string | null> {
  if (accessInMemory === null) accessInMemory = await SecureStore.getItemAsync(ACCESS_KEY);
  return accessInMemory;
}

export async function readTokens(): Promise<{ access: string | null; refresh: string | null }> {
  const [access, refresh] = await Promise.all([
    SecureStore.getItemAsync(ACCESS_KEY),
    SecureStore.getItemAsync(REFRESH_KEY),
  ]);
  accessInMemory = access;
  return { access, refresh };
}

export async function writeTokens(access: string, refresh: string): Promise<void> {
  accessInMemory = access;
  await Promise.all([
    SecureStore.setItemAsync(ACCESS_KEY, access),
    SecureStore.setItemAsync(REFRESH_KEY, refresh),
  ]);
}

/**
 * Drops the identity as well as the tokens: a new installation id is what
 * makes the next launch a different person rather than the same one again.
 */
export async function forgetSession(): Promise<void> {
  accessInMemory = null;
  await Promise.all([
    SecureStore.deleteItemAsync(ACCESS_KEY),
    SecureStore.deleteItemAsync(REFRESH_KEY),
    SecureStore.deleteItemAsync(INSTALLATION_KEY),
  ]);
}
