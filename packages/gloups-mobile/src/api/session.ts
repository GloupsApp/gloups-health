import * as SecureStore from "expo-secure-store";

const SESSION_KEY = "gloups.session";

/** What the anonymous sign-in kept, removed so no old token lingers in the keychain. */
const LEGACY_KEYS = [
  "gloups.installationId",
  "gloups.accessToken",
  "gloups.refreshToken",
];

export interface Session {
  /** The signed session token, sent as a bearer. */
  readonly token: string;
  readonly userId: string;
  /** The address signed in with, shown in Réglages. */
  readonly email: string;
}

/** Undefined until the keychain has been read; null once it said there is no session. */
let inMemory: Session | null | undefined;

function parse(stored: string | null): Session | null {
  if (stored === null) {
    return null;
  }
  try {
    const value = JSON.parse(stored) as Partial<Session>;

    return typeof value.token === "string" && typeof value.userId === "string"
      ? {
          email: typeof value.email === "string" ? value.email : "",
          token: value.token,
          userId: value.userId,
        }
      : null;
  } catch {
    return null;
  }
}

/** The keychain is read on a cold start only; every later request uses memory. */
export async function readSession(): Promise<Session | null> {
  if (inMemory === undefined) {
    inMemory = parse(await SecureStore.getItemAsync(SESSION_KEY));
  }
  return inMemory;
}

export async function writeSession(session: Session): Promise<void> {
  inMemory = session;
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

/** Signed out on this phone: the next launch starts at the welcome screen. */
export async function forgetSession(): Promise<void> {
  inMemory = null;
  await Promise.all(
    [SESSION_KEY, ...LEGACY_KEYS].map((key) => SecureStore.deleteItemAsync(key))
  );
}
