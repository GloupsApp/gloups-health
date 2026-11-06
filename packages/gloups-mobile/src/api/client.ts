import Constants from 'expo-constants';
import { trackHttp } from '@/telemetry';
import { getOrCreateInstallationId, readAccessToken, readTokens, writeTokens } from './session';

const BASE_URL =
  (Constants.expoConfig?.extra?.apiUrl as string | undefined) ?? 'http://localhost:3000';

/** Signs in or rotates; a request that reached nobody says so the way apiFetch does. */
async function authenticate(path: string, body: unknown): Promise<string | null> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('network_error');
  }
  if (!response.ok) return null;

  const tokens = (await response.json()) as { accessToken: string; refreshToken: string };
  await writeTokens(tokens.accessToken, tokens.refreshToken);
  return tokens.accessToken;
}

async function signInAnonymously(): Promise<string> {
  const token = await authenticate('/auth/anonymous', { installationId: await getOrCreateInstallationId() });
  if (token === null) throw new Error('sign_in_failed');
  return token;
}

async function refreshSession(refreshToken: string): Promise<string> {
  return (await authenticate('/auth/refresh', { refreshToken })) ?? signInAnonymously();
}

/**
 * Takes over the account a recovery code names, on this installation. False
 * when the server refuses the code; throws network_error when it was not reached.
 */
export async function recoverAccount(code: string): Promise<boolean> {
  return (await authenticate('/auth/recover', { code, installationId: await getOrCreateInstallationId() })) !== null;
}

let sessionInFlight: Promise<string> | null = null;
let renewalInFlight: Promise<string> | null = null;

/**
 * A refresh token is single use, and the app fires half a dozen requests at
 * once on launch. Without this, an expired access token sends them all into
 * their own rotation: the first wins and the rest find their token revoked.
 */
export async function renewSession(): Promise<string> {
  if (renewalInFlight !== null) return renewalInFlight;

  renewalInFlight = (async () => {
    const { refresh } = await readTokens();
    return refresh ? refreshSession(refresh) : signInAnonymously();
  })();

  try {
    return await renewalInFlight;
  } finally {
    renewalInFlight = null;
  }
}

/**
 * Shared across concurrent callers: the day screen, the profile and the offline
 * queue all ask for a session at the same moment on launch.
 */
export async function ensureSession(): Promise<string> {
  if (sessionInFlight !== null) return sessionInFlight;

  sessionInFlight = (async () => (await readAccessToken()) ?? renewSession())();

  try {
    return await sessionInFlight;
  } finally {
    sessionInFlight = null;
  }
}

export function streamPath(path: string): string {
  return `${BASE_URL}${path}`;
}

export async function authHeaders(): Promise<Record<string, string>> {
  return { authorization: `Bearer ${await ensureSession()}` };
}

/**
 * An image source the RN <Image> can fetch itself, headers included. The token
 * is short lived, so this is resolved at render rather than cached.
 */
export async function authedImageSource(
  path: string,
): Promise<{ uri: string; headers: Record<string, string> }> {
  return { uri: `${BASE_URL}${path}`, headers: await authHeaders() };
}

/**
 * The answer's raw text, for a caller that can skip parsing when nothing
 * changed. Throws network_error or api_error_<status> like apiFetch.
 */
export async function apiText(path: string, init: RequestInit = {}): Promise<string> {
  const token = await ensureSession();
  const call = async (accessToken: string) => {
    const startedAt = Date.now();
    try {
      const response = await fetch(`${BASE_URL}${path}`, {
        ...init,
        headers: { ...init.headers, authorization: `Bearer ${accessToken}` },
      });
      trackHttp(response.status, Date.now() - startedAt);
      return response;
    } catch {
      // fetch only throws when the request never reached anyone.
      trackHttp('network_error', Date.now() - startedAt);
      throw new Error('network_error');
    }
  };

  let response = await call(token);

  if (response.status === 401) {
    // An access token lives fifteen minutes and is kept until it is refused,
    // so this is the ordinary path, not the exceptional one. A token another
    // request already renewed is used as is: rotating again spends it.
    const current = await readAccessToken();
    response = await call(current !== null && current !== token ? current : await renewSession());
  }

  if (!response.ok) throw new Error(`api_error_${response.status}`);

  // A 204 carries no body, and parsing one as JSON throws: a successful delete
  // was being reported to the user as a failure.
  if (response.status === 204) return '';
  return response.text();
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const text = await apiText(path, init);
  return (text.length === 0 ? undefined : JSON.parse(text)) as T;
}

/** Who the server knows this phone as: the subject of the access token. */
export async function currentUserId(): Promise<string> {
  const payload = (await ensureSession()).split('.')[1] ?? '';
  const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
  const claims = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as { sub: string };
  return claims.sub;
}

/**
 * Names one creation. A send whose answer never arrived cannot be told from a
 * refusal, so the phone sends again; under the same name, the server hands
 * back the meal it already made rather than making a second one.
 */
export function newRequestId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
