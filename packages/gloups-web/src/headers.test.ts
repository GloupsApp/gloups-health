import { expect, test } from "bun:test";

import { Array as Arr, Effect, String as Str } from "effect";

const text = (url: string) =>
  Effect.promise(() => Bun.file(new URL(url)).text());

test("the policy lets through the one inline style the router writes, and nothing else", () =>
  Effect.gen(function* () {
    const headers = yield* text(import.meta.resolve("../public/_headers"));
    const router = yield* text(
      import.meta.resolve("effect/ui/html/BrowserRouter")
    );
    const [, style = ""] =
      /setAttribute\("style",\s*"(?<style>[^"]+)"\)/u.exec(router) ?? [];
    const hash = new Bun.CryptoHasher("sha256").update(style).digest("base64");

    expect(style).not.toBe("");
    // The whole of it: a page here asks for passwords and lets agents in, so
    // no other site may frame it, and no other script may run.
    const policy = [
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self'",
      `style-src-attr 'unsafe-hashes' 'sha256-${hash}'`,
      "img-src 'self' data:",
      "connect-src 'self'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "require-trusted-types-for 'script'",
    ];
    const [everywhere = ""] = Str.split(headers, "\n\n");
    expect(Str.split(everywhere, "\n")).toEqual(
      expect.arrayContaining([
        "/*",
        `  Content-Security-Policy: ${Arr.join(policy, "; ")}`,
        "  X-Frame-Options: DENY",
      ])
    );
  }).pipe(Effect.runPromise));
