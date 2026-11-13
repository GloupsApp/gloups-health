jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: { apiUrl: "http://api" } } },
}));

import { signOutOfServer } from "./auth";
import { apiFetch, currentUserId, signedIn, whenSignedOut } from "./client";
import { readSession, writeSession } from "./session";

function answer(status: number, body = ""): void {
  globalThis.fetch = jest.fn(
    async () => new Response(body, { status })
  ) as unknown as typeof fetch;
}

/** Nothing signs in on its own: without a session, the phone goes back to the welcome screen. */
describe("a phone without a session", () => {
  const told = jest.fn();
  let stop: () => void;

  beforeEach(async () => {
    told.mockClear();
    stop = whenSignedOut(told);
    signedIn();
  });

  afterEach(() => stop());

  it("says nothing after a sign-out the person chose, so a late request leaves the sign-in screen alone", async () => {
    await writeSession({ token: "kept", userId: "u1", email: "" });
    answer(200, "{}");
    await signOutOfServer();

    await expect(apiFetch("/me")).rejects.toThrow("signed_out");

    expect(told).not.toHaveBeenCalled();
  });

  it("sends nothing and says it is signed out, once however many screens ask", async () => {
    await writeSession({ token: "gone", userId: "u1", email: "" });
    answer(401);
    await expect(apiFetch("/me")).rejects.toThrow("signed_out");

    globalThis.fetch = jest.fn() as unknown as typeof fetch;
    await expect(
      Promise.all([apiFetch("/me"), apiFetch("/days/today")])
    ).rejects.toThrow("signed_out");
    await expect(currentUserId()).rejects.toThrow("signed_out");

    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("forgets a session the server refuses", async () => {
    await writeSession({ token: "ended", userId: "u1", email: "" });
    answer(401);

    await expect(apiFetch("/me")).rejects.toThrow("signed_out");

    await expect(readSession()).resolves.toBeNull();
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("keeps a newer session that replaced the refused one meanwhile", async () => {
    await writeSession({ token: "old", userId: "u1", email: "" });
    globalThis.fetch = jest.fn(async () => {
      await writeSession({ token: "new", userId: "u2", email: "" });
      return new Response("", { status: 401 });
    }) as unknown as typeof fetch;

    await expect(apiFetch("/me")).rejects.toThrow("signed_out");

    await expect(readSession()).resolves.toMatchObject({ token: "new" });
  });

  it("labels a body as JSON when the caller did not, and keeps a label it chose", async () => {
    await writeSession({ token: "signed.token", userId: "u1", email: "" });
    answer(200, "{}");

    await apiFetch("/me/health-consent", {
      method: "PUT",
      body: '{"version":1}',
    });
    await apiFetch("/upload", {
      method: "POST",
      body: "x",
      headers: { "Content-Type": "text/csv" },
    });
    await apiFetch("/me");

    const sent = (globalThis.fetch as jest.Mock).mock.calls.map(
      ([, init]) => (init as RequestInit).headers
    );
    expect(sent[0]).toMatchObject({ "content-type": "application/json" });
    expect(sent[1]).toEqual({
      "accept-language": "fr",
      "Content-Type": "text/csv",
      authorization: "Bearer signed.token",
    });
    expect(sent[2]).toEqual({
      "accept-language": "fr",
      authorization: "Bearer signed.token",
    });
  });

  it("sends the session as a bearer", async () => {
    await writeSession({ token: "signed.token", userId: "u1", email: "" });
    answer(200, '{"ok":true}');

    await expect(apiFetch("/me")).resolves.toEqual({ ok: true });

    const [, init] = (globalThis.fetch as jest.Mock).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(init.headers).toMatchObject({
      authorization: "Bearer signed.token",
    });
  });
});
