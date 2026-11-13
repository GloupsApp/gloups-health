import { signOutOfServer } from "./auth";
import { apiFetch, currentUserId, signedIn, whenSignedOut } from "./client";
import { fakeFetch, unreachable } from "./fake-fetch";
import type { FetchCall } from "./fake-fetch";
import { readSession, writeSession } from "./session";

const answer = (status: number, body = ""): FetchCall[] =>
  fakeFetch(() => Promise.resolve(new Response(body, { status })));

/** Nothing signs in on its own: without a session, the phone goes back to the welcome screen. */
describe("a phone without a session", () => {
  const told = jest.fn();
  let stop: () => void;

  beforeEach(() => {
    told.mockClear();
    stop = whenSignedOut(told);
    signedIn();
  });

  afterEach(() => stop());

  it("says nothing after a sign-out the person chose, so a late request leaves the sign-in screen alone", async () => {
    await writeSession({ email: "", token: "kept", userId: "u1" });
    answer(200, "{}");
    await signOutOfServer();

    await expect(apiFetch("/me")).rejects.toThrow("signed_out");

    expect(told).not.toHaveBeenCalled();
  });

  it("sends nothing and says it is signed out, once however many screens ask", async () => {
    await writeSession({ email: "", token: "gone", userId: "u1" });
    answer(401);
    await expect(apiFetch("/me")).rejects.toThrow("signed_out");

    const calls = fakeFetch(unreachable);

    await expect(
      Promise.all([apiFetch("/me"), apiFetch("/days/today")])
    ).rejects.toThrow("signed_out");
    await expect(currentUserId()).rejects.toThrow("signed_out");

    expect(calls).toHaveLength(0);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("forgets a session the server refuses", async () => {
    await writeSession({ email: "", token: "ended", userId: "u1" });
    answer(401);

    await expect(apiFetch("/me")).rejects.toThrow("signed_out");

    await expect(readSession()).resolves.toBeNull();
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("keeps a newer session that replaced the refused one meanwhile", async () => {
    await writeSession({ email: "", token: "old", userId: "u1" });
    fakeFetch(async () => {
      await writeSession({ email: "", token: "new", userId: "u2" });

      return new Response("", { status: 401 });
    });

    await expect(apiFetch("/me")).rejects.toThrow("signed_out");

    await expect(readSession()).resolves.toMatchObject({ token: "new" });
  });

  it("labels a body as JSON when the caller did not, and keeps a label it chose", async () => {
    await writeSession({ email: "", token: "signed.token", userId: "u1" });

    const calls = answer(200, "{}");

    await apiFetch("/me/health-consent", {
      body: '{"version":1}',
      method: "PUT",
    });
    await apiFetch("/upload", {
      body: "x",
      headers: { "Content-Type": "text/csv" },
      method: "POST",
    });
    await apiFetch("/me");

    const sent = calls.map((call) => call.init.headers);

    expect(sent[0]).toMatchObject({ "content-type": "application/json" });
    expect(sent[1]).toEqual({
      "Content-Type": "text/csv",
      "accept-language": "fr",
      authorization: "Bearer signed.token",
    });
    expect(sent[2]).toEqual({
      "accept-language": "fr",
      authorization: "Bearer signed.token",
    });
  });

  it("sends the session as a bearer", async () => {
    await writeSession({ email: "", token: "signed.token", userId: "u1" });

    const calls = answer(200, '{"ok":true}');

    await expect(apiFetch("/me")).resolves.toEqual({ ok: true });

    const [call] = calls;

    expect(call.init.headers).toMatchObject({
      authorization: "Bearer signed.token",
    });
  });
});
