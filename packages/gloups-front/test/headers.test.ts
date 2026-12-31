import { expect, test } from "bun:test";

/** What Cloudflare reads of `_headers`: it drops a rule with two wildcards without a word. */
const rules = (
  await Bun.file(new URL("../public/_headers", import.meta.url)).text()
)
  .trim()
  .split("\n\n")
  .map((rule) => rule.split("\n").map((line) => line.trim()))
  .filter(([address = ""]) => address.split("*").length <= 2);

/** The headers of an address, a named part standing for one label of the host. */
const headersOf = (address: string) =>
  rules
    .filter(([rule = ""]) => {
      const { host, pathname } = new URL(address);
      const asked = rule.startsWith("/")
        ? pathname
        : `https://${host}${pathname}`;
      const pattern = rule
        .replaceAll(/[.?+^$()[\]{}|\\]/gu, String.raw`\$&`)
        .replaceAll(/:[a-z]\w*/giu, "[^/.]+")
        .replaceAll("*", ".*");
      return new RegExp(`^${pattern}$`, "u").test(asked);
    })
    .flatMap(([, ...headers]) => headers);

const HIDDEN = "X-Robots-Tag: noindex";

test("a preview stays out of search results, and the real address does not", () => {
  const preview = "https://gloups-gloupsfront-pr-7-x.example.workers.dev";
  for (const path of ["/", "/privacy"]) {
    expect(headersOf(preview + path)).toContain(HIDDEN);
    expect(headersOf(`https://gloups.app${path}`)).not.toContain(HIDDEN);
  }
});

test("no other site may frame a page, at either address", () => {
  for (const origin of [
    "https://gloups.app",
    "https://x.example.workers.dev",
  ]) {
    expect(headersOf(`${origin}/`)).toEqual(
      expect.arrayContaining([
        "X-Frame-Options: DENY",
        "Strict-Transport-Security: max-age=31536000",
      ])
    );
  }
});
