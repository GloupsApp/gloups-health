import Constants from "expo-constants";

import { currentLanguage } from "@/i18n";
import { trackHttp } from "@/telemetry";

import { forgetSession, readSession } from "./session";

export const BASE_URL =
  (Constants.expoConfig?.extra?.apiUrl as string | undefined) ??
  "http://localhost:3000";

let onSignedOut: (() => void) | null = null;
let told = false;

/** Who to tell, once, when the phone finds itself signed out: the root layout. */
export function whenSignedOut(listener: () => void): () => void {
  onSignedOut = listener;

  return () => {
    if (onSignedOut === listener) {
      onSignedOut = null;
    }
  };
}

/** A new session: the next sign-out is news again. */
export function signedIn(): void {
  told = false;
}

/**
 * Signed out on purpose: the screen already knows. A late request finding no
 * session must not send the person back from the sign-in screen they are on.
 */
export function signedOutOnPurpose(): void {
  told = true;
}

function signedOut(): Error {
  if (!told) {
    told = true;
    onSignedOut?.();
  }

  return new Error("signed_out");
}

/**
 * The session token, or signed_out when there is none. Nothing signs in on its
 * own any more: the person does, from the welcome screen.
 */
export async function ensureSession(): Promise<string> {
  const session = await readSession();

  if (session === null) {
    throw signedOut();
  }
  return session.token;
}

/**
 * The server refused this token. A session lasts weeks and moves forward while
 * it is used, so a refusal means it ended: signed out elsewhere, or the account
 * erased. Unless another sign-in replaced it meanwhile, this phone is signed out.
 */
export async function sessionRefused(token: string): Promise<Error> {
  if ((await readSession())?.token === token) {
    await forgetSession();
  }
  return signedOut();
}

export function streamPath(path: string): string {
  return `${BASE_URL}${path}`;
}

/**
 * The language the app speaks, so the server answers in it: what the coach
 * says, the dishes it names, the notes it writes. Read at each request, so a
 * change in the settings applies to the next one.
 */
export function languageHeaders(): Record<string, string> {
  return { "accept-language": currentLanguage() };
}

export async function authHeaders(): Promise<Record<string, string>> {
  return {
    authorization: `Bearer ${await ensureSession()}`,
    ...languageHeaders(),
  };
}

/**
 * An image source the RN <Image> can fetch itself, headers included. The token
 * is short lived, so this is resolved at render rather than cached.
 */
export async function authedImageSource(
  path: string
): Promise<{ uri: string; headers: Record<string, string> }> {
  return { headers: await authHeaders(), uri: `${BASE_URL}${path}` };
}

/**
 * The answer's raw text, for a caller that can skip parsing when nothing
 * changed. Throws network_error or api_error_<status> like apiFetch.
 */
export async function apiText(
  path: string,
  init: RequestInit = {}
): Promise<string> {
  const token = await ensureSession();
  // Every body the app sends is JSON. React Native labels a bare string
  // text/plain, which the server reads as no body at all: the health consent
  // was refused that way.
  const given = (init.headers ?? {}) as Record<string, string>;

  const named = Object.keys(given).some(
    (header) => header.toLowerCase() === "content-type"
  );

  const json: Record<string, string> =
    typeof init.body === "string" && !named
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
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const text = await apiText(path, init);

  return (text.length === 0 ? undefined : JSON.parse(text)) as T;
}

/** Who the server knows this phone as. */
export async function currentUserId(): Promise<string> {
  const session = await readSession();

  if (session === null) {
    throw signedOut();
  }
  return session.userId;
}

/**
 * Names one creation. A send whose answer never arrived cannot be told from a
 * refusal, so the phone sends again; under the same name, the server hands
 * back the meal it already made rather than making a second one.
 */
export function newRequestId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();

  return (
    uuid ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  );
}
