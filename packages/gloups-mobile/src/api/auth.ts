import {
  BASE_URL,
  ensureSession,
  signedIn,
  signedOutOnPurpose,
} from "./client";
import { textOf } from "./json";
import type { Json } from "./json";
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
  readonly trouble: SignInTrouble;

  constructor(trouble: SignInTrouble) {
    super(trouble);
    this.name = "SignInError";
    this.trouble = trouble;
  }
}

/** Better Auth's error codes, read as the troubles above. Anything else is a plain refusal. */
const TROUBLES = new Map<Json | undefined, SignInTrouble>([
  ["INVALID_EMAIL_OR_PASSWORD", "wrong_password"],
  ["USER_ALREADY_EXISTS", "address_taken"],
  ["USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", "address_taken"],
  ["INVALID_EMAIL", "address_invalid"],
  ["PASSWORD_TOO_SHORT", "password_too_short"],
  ["PASSWORD_TOO_LONG", "password_too_long"],
  // The address belongs to an account opened another way, which Apple or Google cannot vouch for.
  ["OAUTH_LINK_ERROR", "other_sign_in"],
]);

/** What Better Auth answers a sign-in with, before its fields are checked. */
interface AuthAnswer {
  readonly code?: Json;
  readonly user?: { readonly id?: Json; readonly email?: string };
}

const post = async <Body extends object>(
  path: string,
  body: Body,
  headers: Record<string, string> = {}
): Promise<Response> => {
  try {
    return await fetch(`${BASE_URL}/api/auth${path}`, {
      body: JSON.stringify(body),
      // The token travels in a header; a cookie jar would only send it back unasked.
      credentials: "omit",
      headers: { "content-type": "application/json", ...headers },
      method: "POST",
    });
  } catch {
    throw new SignInError("network");
  }
};

const troubleOf = async (response: Response): Promise<SignInTrouble> => {
  if (response.status === 429) {
    return "too_many_tries";
  }

  const body: AuthAnswer = await response.json().catch(() => ({}));

  return TROUBLES.get(body.code) ?? "refused";
};

/** Keeps the session a successful sign-in answers with. */
const settle = async (response: Response): Promise<void> => {
  if (!response.ok) {
    throw new SignInError(await troubleOf(response));
  }

  const token = response.headers.get("set-auth-token");

  const { user }: AuthAnswer = await response.json();
  const userId = textOf(user?.id);

  if (token === null || userId === null) {
    throw new SignInError("refused");
  }

  await writeSession({ email: user?.email ?? "", token, userId });
  signedIn();
};

/** The address is kept, and nothing else: no name is asked for. */
export const signUpWithEmail = async (
  email: string,
  password: string
): Promise<void> => {
  await settle(
    await post("/sign-up/email", { email: email.trim(), name: "", password })
  );
};

export const signInWithEmail = async (
  email: string,
  password: string
): Promise<void> => {
  await settle(await post("/sign-in/email", { email: email.trim(), password }));
};

/** The identity token Apple's or Google's own sheet handed back, checked by the server. */
export const signInWithIdToken = async (
  provider: "apple" | "google",
  token: string,
  nonce?: string
): Promise<void> => {
  await settle(
    await post("/sign-in/social", {
      idToken: nonce === undefined ? { token } : { nonce, token },
      provider,
    })
  );
};

/**
 * Ends the session on the server, then forgets it here. Signing out works
 * offline too: the server's copy then simply expires.
 */
export const signOutOfServer = async (): Promise<void> => {
  try {
    const token = await ensureSession();
    await post("/sign-out", {}, { authorization: `Bearer ${token}` });
  } catch {
    // Already signed out, or no network: either way this phone forgets it.
  }

  signedOutOnPurpose();
  await forgetSession();
};
