jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: { apiUrl: "http://api" } } },
}));

import {
  SignInError,
  signInWithEmail,
  signInWithIdToken,
  signOutOfServer,
  signUpWithEmail,
} from "./auth";
import { readSession, writeSession } from "./session";

function answer(
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): jest.Mock {
  const fetch = jest.fn(
    async () => new Response(JSON.stringify(body), { status, headers })
  );
  globalThis.fetch = fetch as unknown as typeof globalThis.fetch;
  return fetch;
}

const signedIn = {
  user: { id: "user-1", email: "ada@example.test" },
  token: "bare-token",
};

async function trouble(attempt: Promise<void>): Promise<string> {
  const error = await attempt.then(
    () => null,
    (failure: unknown) => failure
  );
  if (!(error instanceof SignInError))
    throw new Error(`expected a SignInError, got ${String(error)}`);
  return error.trouble;
}

describe("signing in", () => {
  it("keeps the signed token, not the bare one, with the account and its address", async () => {
    const fetch = answer(200, signedIn, {
      "set-auth-token": "bare-token.signature",
    });

    await signUpWithEmail(" ada@example.test ", "synthetic-password-1");

    await expect(readSession()).resolves.toEqual({
      token: "bare-token.signature",
      userId: "user-1",
      email: "ada@example.test",
    });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api/api/auth/sign-up/email");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "ada@example.test",
      password: "synthetic-password-1",
      name: "",
    });
  });

  it("hands Apple’s token and its nonce to the server", async () => {
    const fetch = answer(200, signedIn, {
      "set-auth-token": "apple.signature",
    });

    await signInWithIdToken("apple", "apple-identity-token", "raw-nonce");

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api/api/auth/sign-in/social");
    expect(JSON.parse(String(init.body))).toEqual({
      provider: "apple",
      idToken: { token: "apple-identity-token", nonce: "raw-nonce" },
    });
  });

  it("names each refusal the screen explains", async () => {
    answer(401, { code: "INVALID_EMAIL_OR_PASSWORD" });
    expect(await trouble(signInWithEmail("ada@example.test", "wrong"))).toBe(
      "wrong_password"
    );

    answer(422, { code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" });
    expect(
      await trouble(signUpWithEmail("ada@example.test", "synthetic-password-1"))
    ).toBe("address_taken");

    answer(400, { code: "PASSWORD_TOO_SHORT" });
    expect(await trouble(signUpWithEmail("ada@example.test", "short"))).toBe(
      "password_too_short"
    );

    answer(401, { code: "OAUTH_LINK_ERROR", message: "account not linked" });
    expect(await trouble(signInWithIdToken("google", "google-token"))).toBe(
      "other_sign_in"
    );

    answer(429, { statusCode: 429 });
    expect(await trouble(signInWithEmail("ada@example.test", "wrong"))).toBe(
      "too_many_tries"
    );

    answer(500, { message: "Internal" });
    expect(await trouble(signInWithEmail("ada@example.test", "wrong"))).toBe(
      "refused"
    );
  });

  it("tells a network failure apart", async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new TypeError("Network request failed");
    }) as unknown as typeof fetch;

    expect(
      await trouble(signInWithEmail("ada@example.test", "synthetic-password-1"))
    ).toBe("network");
  });

  it("refuses an answer without a token rather than keeping half a session", async () => {
    await writeSession({ token: "kept", userId: "u0", email: "" });
    answer(200, signedIn);

    expect(
      await trouble(signInWithEmail("ada@example.test", "synthetic-password-1"))
    ).toBe("refused");
    await expect(readSession()).resolves.toMatchObject({ token: "kept" });
  });
});

describe("signing out", () => {
  it("ends the session on the server, then forgets it here", async () => {
    await writeSession({ token: "signed.token", userId: "u1", email: "" });
    const fetch = answer(200, { success: true });

    await signOutOfServer();

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api/api/auth/sign-out");
    expect(init.headers).toMatchObject({
      authorization: "Bearer signed.token",
    });
    await expect(readSession()).resolves.toBeNull();
  });

  it("forgets the session even when the server cannot be reached", async () => {
    await writeSession({ token: "signed.token", userId: "u1", email: "" });
    globalThis.fetch = jest.fn(async () => {
      throw new TypeError("Network request failed");
    }) as unknown as typeof fetch;

    await signOutOfServer();

    await expect(readSession()).resolves.toBeNull();
  });
});
