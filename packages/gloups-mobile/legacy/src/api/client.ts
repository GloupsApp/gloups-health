import Constants from "expo-constants";

import { currentLanguage } from "@/i18n";
import { trackHttp } from "@/telemetry";

import { forgetSession, readSession } from "./session";
import { streamSse } from "./sse";
import type { StreamOptions } from "./sse";

/** The app config's `extra` holds any value; the app config sets apiUrl as text. */
const configuredUrl: string | undefined = Constants.expoConfig?.extra?.apiUrl;

export const BASE_URL = configuredUrl ?? "http://localhost:3000";

let onSignedOut: (() => void) | null = null;
let told = false;

/** Who to tell, once, when the phone finds itself signed out: the root layout. */
export const whenSignedOut = (listener: () => void): (() => void) => {
  onSignedOut = listener;

  return () => {
    if (onSignedOut === listener) {
      onSignedOut = null;
    }
  };
};

/** A new session: the next sign-out is news again. */
export const signedIn = (): void => {
  told = false;
};

/**
 * Signed out on purpose: the screen already knows. A late request finding no
 * session must not send the person back from the sign-in screen they are on.
 */
export const signedOutOnPurpose = (): void => {
  told = true;
};

const signedOut = (): Error => {
  if (!told) {
    told = true;
    onSignedOut?.();
  }

  return new Error("signed_out");
};

/**
 * The session token, or signed_out when there is none. Nothing signs in on its
 * own any more: the person does, from the welcome screen.
 */
export const ensureSession = async (): Promise<string> => {
  const session = await readSession();

  if (session === null) {
    throw signedOut();
  }

  return session.token;
};

/**
 * The server refused this token. A session lasts weeks and moves forward while
 * it is used, so a refusal means it ended: signed out elsewhere, or the account
 * erased. Unless another sign-in replaced it meanwhile, this phone is signed out.
 */
export const sessionRefused = async (token: string): Promise<Error> => {
  const session = await readSession();

  if (session?.token === token) {
    await forgetSession();
  }

  return signedOut();
};

export const streamPath = (path: string): string => `${BASE_URL}${path}`;

/**
 * The language the app speaks, so the server answers in it: what the coach
 * says, the dishes it names, the notes it writes. Read at each request, so a
 * change in the settings applies to the next one.
 */
export const languageHeaders = () => ({
  "accept-language": currentLanguage(),
});

export const authHeaders = async (): Promise<Record<string, string>> => ({
  authorization: `Bearer ${await ensureSession()}`,
  ...languageHeaders(),
});

/**
 * A server-sent-events stream under the session. A 401 signs the phone out
 * here as it does for apiFetch, rather than reading as a failed answer.
 */
export const authedStream = async (
  path: string,
  options: Omit<StreamOptions, "headers" | "url">
): Promise<void> => {
  const token = await ensureSession();

  try {
    await streamSse({
      ...options,
      headers: { authorization: `Bearer ${token}`, ...languageHeaders() },
      url: streamPath(path),
    });
  } catch (error) {
    if (error instanceof Error && error.message === "api_error_401") {
      throw await sessionRefused(token);
    }

    throw error;
  }
};

/**
 * An image source the RN <Image> can fetch itself, headers included. The token
 * is short lived, so this is resolved at render rather than cached.
 */
export const authedImageSource = async (
  path: string
): Promise<{ uri: string; headers: Record<string, string> }> => ({
  headers: await authHeaders(),
  uri: `${BASE_URL}${path}`,
});

/**
 * The answer's raw text, for a caller that can skip parsing when nothing
 * changed. Throws network_error or api_error_<status> like apiFetch.
 */
export const apiText = async (
  path: string,
  init: RequestInit = {}
): Promise<string> => {
  const token = await ensureSession();
  // Every body the app sends is JSON. React Native labels a bare string
  // text/plain, which the server reads as no body at all: the health consent
  // was refused that way.
  // SAFETY: every caller in the app passes headers as a plain object, never a
  // Headers instance or a list of pairs.
  const given = (init.headers ?? {}) as Record<string, string>;

  const named = Object.keys(given).some(
    (header) => header.toLowerCase() === "content-type"
  );

  const json: Record<string, string> =
    // Only a string equals its own text: FormData or a blob does not.
    init.body === String(init.body) && !named
      ? { "content-type": "application/json" }
      : {};

  const call = async (accessToken: string) => {
    const startedAt = Date.now();

    try {
      const response = await fetch(`${BASE_URL}${path}`, {
        ...init,
        headers: {
          ...languageHeaders(),
          ...json,
          ...given,
          authorization: `Bearer ${accessToken}`,
        },
      });

      trackHttp(response.status, Date.now() - startedAt);

      return response;
    } catch {
      // fetch only throws when the request never reached anyone.
      trackHttp("network_error", Date.now() - startedAt);
      throw new Error("network_error");
    }
  };

  const response = await call(token);

  if (response.status === 401) {
    throw await sessionRefused(token);
  }

  if (!response.ok) {
    throw new Error(`api_error_${response.status}`);
  }

  // A 204 carries no body, and parsing one as JSON throws: a successful delete
  // was being reported to the user as a failure.
  if (response.status === 204) {
    return "";
  }

  return response.text();
};

export const apiFetch = async <T>(
  path: string,
  init: RequestInit = {}
): Promise<T> => {
  const text = await apiText(path, init);

  // SAFETY: the caller names the shape its route answers with; the server's
  // contract, not this client, decides it. An empty answer is a 204.
  return (text.length === 0 ? undefined : JSON.parse(text)) as T;
};

/** Who the server knows this phone as. */
export const currentUserId = async (): Promise<string> => {
  const session = await readSession();

  if (session === null) {
    throw signedOut();
  }

  return session.userId;
};

/**
 * Names one creation. A send whose answer never arrived cannot be told from a
 * refusal, so the phone sends again; under the same name, the server hands
 * back the meal it already made rather than making a second one.
 */
export const newRequestId = (): string => {
  const uuid = globalThis.crypto?.randomUUID?.();

  return (
    uuid ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  );
};
