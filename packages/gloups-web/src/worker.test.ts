import { describe, expect, it } from "bun:test";

import worker from "./worker.ts";

const answers = (body: string) => ({
  fetch: () => Promise.resolve(new Response(body)),
});

const env = { API: answers("api"), ASSETS: answers("files") };

describe("the web's Worker", () => {
  it.each([
    ["/api/me/agents", "api"],
    // A live read of the journal, which names what it follows in the query.
    ["/api?read=1", "api"],
    ["/api/auth/sign-in/email?x=1", "api"],
    ["/", "files"],
    ["/consent?scope=/api/", "files"],
    ["/apiary", "files"],
  ])("sends %s to the %s", (path, expected) =>
    expect(
      worker
        .fetch(new Request(`https://my.gloups.app${path}`), env)
        .then((response) => response.text())
    ).resolves.toBe(expected)
  );
});
