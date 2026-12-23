import { expect, test } from "bun:test";

import { Effect } from "effect";

const text = (url: string) =>
  Effect.promise(() => Bun.file(new URL(url)).text());

test("the policy lets through the one inline style the router writes, and no other", () =>
  Effect.gen(function* () {
    const headers = yield* text(import.meta.resolve("../public/_headers"));
    const router = yield* text(
      import.meta.resolve("effect/ui/html/BrowserRouter")
    );
    const [, style = ""] =
      /setAttribute\("style",\s*"(?<style>[^"]+)"\)/u.exec(router) ?? [];
    const hash = new Bun.CryptoHasher("sha256").update(style).digest("base64");

    expect(style).not.toBe("");
    expect(headers).toContain(
      `style-src-attr 'unsafe-hashes' 'sha256-${hash}';`
    );
    expect(headers).not.toContain("unsafe-inline");
  }).pipe(Effect.runPromise));
