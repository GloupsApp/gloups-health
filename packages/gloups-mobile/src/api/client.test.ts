jest.mock("./session", () => ({
  forgetSession: jest.fn(async () => undefined),
  readSession: jest.fn(async () => ({
    token: "token-1",
    userId: "user-1",
    email: "",
  })),
}));

import { useLanguageStore } from "@/i18n";

import { apiFetch, authHeaders } from "./client";

const originalFetch = globalThis.fetch;

function reply(status: number, body?: string): void {
  globalThis.fetch = jest.fn(async () => ({
    json: async () => JSON.parse(body ?? ""),
    ok: status < 400,
    status,
    text: async () => body ?? "",
  })) as unknown as typeof fetch;
}

describe("apiFetch", () => {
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
    reply(200, "{}");
    await apiFetch("/whatever", { headers: { "x-extra": "1" } });

    const [, init] = (globalThis.fetch as jest.Mock).mock.calls[0] as [
      string,
      RequestInit,
    ];

    expect(init.headers).toMatchObject({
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
    globalThis.fetch = jest.fn(async () => {
      throw new TypeError("Network request failed");
    }) as unknown as typeof fetch;

    await expect(apiFetch("/whatever")).rejects.toThrow("network_error");
  });
});
