import * as SecureStore from "expo-secure-store";

import { textOf } from "./json";
import type { JsonObject } from "./json";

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

const parse = (stored: string | null): Session | null => {
  if (stored === null) {
    return null;
  }

  try {
    // Typed as an object for the field reads: a stored null throws there and
    // lands in the catch, and any other non-object has no token to find.
    const value: JsonObject = JSON.parse(stored);
    const token = textOf(value.token);
    const userId = textOf(value.userId);

    return token !== null && userId !== null
      ? { email: textOf(value.email) ?? "", token, userId }
      : null;
  } catch {
    return null;
  }
};

/** The part of the keychain a session needs, so a test can hand in its own. */
export interface Keychain {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
}

export interface SessionStore {
  readonly readSession: () => Promise<Session | null>;
  readonly writeSession: (session: Session) => Promise<void>;
  readonly forgetSession: () => Promise<void>;
}

/** The session kept in one keychain, as one launch of the app sees it. */
export const sessionStore = (keychain: Keychain): SessionStore => {
  /** Undefined until the keychain has been read; null once it said there is no session. */
  let inMemory: Session | null | undefined;

  return {
    /** Signed out on this phone: the next launch starts at the welcome screen. */
    forgetSession: async () => {
      inMemory = null;
      await Promise.all(
        [SESSION_KEY, ...LEGACY_KEYS].map((key) =>
          keychain.deleteItemAsync(key)
        )
      );
    },
    /** The keychain is read on a cold start only; every later request uses memory. */
    readSession: async () => {
      if (inMemory === undefined) {
        inMemory = parse(await keychain.getItemAsync(SESSION_KEY));
      }

      return inMemory;
    },
    writeSession: async (session) => {
      inMemory = session;
      await keychain.setItemAsync(SESSION_KEY, JSON.stringify(session));
    },
  };
};

const phone = sessionStore(SecureStore);

export const { forgetSession, readSession, writeSession } = phone;
