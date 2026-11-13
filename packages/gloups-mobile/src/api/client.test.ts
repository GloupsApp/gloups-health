import { useLanguageStore } from "@/i18n";

import { apiFetch, authHeaders } from "./client";
import { fakeFetch, unreachable } from "./fake-fetch";
import type { FetchCall } from "./fake-fetch";
import { writeSession } from "./session";

const originalFetch = globalThis.fetch;

const reply = (status: number, body?: string): FetchCall[] =>
  fakeFetch(() => Promise.resolve(new Response(body ?? null, { status })));

describe("apiFetch", () => {
  beforeEach(async () => {
    await writeSession({ email: "", token: "token-1", userId: "user-1" });
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it("accepts a 204 with no body rather than choking on it", async () => {
    reply(204);
    await expect(
      apiFetch("/meals/m1", { method: "DELETE" })
    ).resolves.toBeUndefined();
  });

  it("accepts a 200 whose body happens to be empty", async () => {
    reply(200, "");
    await expect(apiFetch("/whatever")).resolves.toBeUndefined();
  });

  it("parses a normal answer", async () => {
    reply(200, '{"ok":true}');
    await expect(apiFetch("/whatever")).resolves.toEqual({ ok: true });
  });

  it("reports the status of a refusal", async () => {
    reply(403, '{"code":"quota_exhausted"}');
    await expect(apiFetch("/whatever")).rejects.toThrow("api_error_403");
  });

  it("tells the server the language the app speaks", async () => {
    const calls = reply(200, "{}");

    await apiFetch("/whatever", { headers: { "x-extra": "1" } });

    const [call] = calls;

    expect(call.init.headers).toMatchObject({
      "accept-language": "fr",
      authorization: "Bearer token-1",
      "x-extra": "1",
    });
  });

  it("follows a change of language from the next request on", async () => {
    useLanguageStore.setState({ language: "en" });

    try {
      expect(await authHeaders()).toEqual({
        "accept-language": "en",
        authorization: "Bearer token-1",
      });
    } finally {
      useLanguageStore.setState({ language: "fr" });
    }
  });

  it("tells a network failure apart from a refusal", async () => {
    fakeFetch(unreachable);

    await expect(apiFetch("/whatever")).rejects.toThrow("network_error");
  });
});
