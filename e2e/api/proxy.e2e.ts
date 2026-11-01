import { randomUUID } from "node:crypto";

import { startHarness } from "@e2e/api/harness";
import { afterAll, beforeAll, describe, expect, test } from "e2e";

describe("Cloudflare origin rate limiting", { serial: true }, () => {
  let harness: Awaited<ReturnType<typeof startHarness>> | undefined;

  beforeAll(async () => {
    harness = await startHarness({ trustCloudflareProxy: true });
  });
  afterAll(async () => {
    await harness?.close();
  });

  const signIn = (ip: string) =>
    fetch(`${harness?.url}/api/auth/sign-in/email`, {
      body: JSON.stringify({
        email: `${randomUUID()}@example.test`,
        password: "Synthetic-password-for-proxy-test",
      }),
      headers: {
        "cf-connecting-ip": ip,
        "content-type": "application/json",
        origin: harness?.url ?? "",
        "x-forwarded-for": randomUUID(),
        "x-gloups-client-ip": randomUUID(),
      },
      method: "POST",
    });

  test("isolates clients using Cloudflare's IP instead of the shared tunnel peer", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await signIn("192.0.2.1")).status).toBe(401);
    }

    expect((await signIn("192.0.2.1")).status).toBe(429);
    expect((await signIn("2001:db8::2")).status).toBe(401);
  });

  test("uses the socket peer when Cloudflare's header is malformed", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await signIn(randomUUID())).status).toBe(401);
    }

    expect((await signIn(randomUUID())).status).toBe(429);
  });
});
