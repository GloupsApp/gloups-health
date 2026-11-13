import {
  BASE_URL,
  ensureSession,
  signedIn,
  signedOutOnPurpose,
} from "./client";
import { forgetSession, writeSession } from "./session";

/** Why a sign-in did not happen, in the words the sign-in screen branches on. */
export type SignInTrouble =
  | "wrong_password"
  | "address_taken"
  | "address_invalid"
  | "password_too_short"
  | "password_too_long"
  | "other_sign_in"
  | "too_many_tries"
  | "refused"
  | "network";

export class SignInError extends Error {
  constructor(readonly trouble: SignInTrouble) {
    super(trouble);
  }
}

/** Better Auth's error codes, read as the troubles above. Anything else is a plain refusal. */
const TROUBLES: Record<string, SignInTrouble> = {
  INVALID_EMAIL_OR_PASSWORD: "wrong_password",
  USER_ALREADY_EXISTS: "address_taken",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "address_taken",
  INVALID_EMAIL: "address_invalid",
  PASSWORD_TOO_SHORT: "password_too_short",
  PASSWORD_TOO_LONG: "password_too_long",
  // The address belongs to an account opened another way, which Apple or Google cannot vouch for.
  OAUTH_LINK_ERROR: "other_sign_in",
};

async function post(
  path: string,
  body: unknown,
  headers: Record<string, string> = {}
): Promise<Response> {
  try {
    return await fetch(`${BASE_URL}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      // The token travels in a header; a cookie jar would only send it back unasked.
      credentials: "omit",
    });
  } catch {
    throw new SignInError("network");
  }
}

async function troubleOf(response: Response): Promise<SignInTrouble> {
  if (response.status === 429) {
    return "too_many_tries";
  }
  const body = (await response.json().catch(() => ({}))) as { code?: string };

  return TROUBLES[body.code ?? ""] ?? "refused";
}

/** Keeps the session a successful sign-in answers with. */
async function settle(response: Response): Promise<void> {
  if (!response.ok) {
    throw new SignInError(await troubleOf(response));
  }
  const token = response.headers.get("set-auth-token");

  const { user } = (await response.json()) as {
    user?: { id?: string; email?: string };
  };

  if (token === null || typeof user?.id !== "string") {
    throw new SignInError("refused");
  }
  await writeSession({ email: user.email ?? "", token, userId: user.id });
  signedIn();
}

/** The address is kept, and nothing else: no name is asked for. */
export async function signUpWithEmail(
  email: string,
  password: string
): Promise<void> {
  await settle(
    await post("/sign-up/email", { email: email.trim(), name: "", password })
  );
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<void> {
  await settle(await post("/sign-in/email", { email: email.trim(), password }));
}

/** The identity token Apple's or Google's own sheet handed back, checked by the server. */
export async function signInWithIdToken(
  provider: "apple" | "google",
  token: string,
  nonce?: string
): Promise<void> {
  await settle(
    await post("/sign-in/social", {
      idToken: nonce === undefined ? { token } : { token, nonce },
      provider,
    })
  );
}

/**
 * Ends the session on the server, then forgets it here. Signing out works
 * offline too: the server's copy then simply expires.
 */
export async function signOutOfServer(): Promise<void> {
  try {
    const token = await ensureSession();
    await post("/sign-out", {}, { authorization: `Bearer ${token}` });
  } catch {
    // Already signed out, or no network: either way this phone forgets it.
  }

  signedOutOnPurpose();
  await forgetSession();
}
