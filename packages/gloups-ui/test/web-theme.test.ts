import { expect, test } from "bun:test";
import path from "node:path";

import { css } from "../scripts/web-theme";

test("the web theme is written from the current tokens", async () => {
  const written = await Bun.file(
    path.resolve(import.meta.dir, "../src/web-theme.css")
  ).text();

  expect(written).toBe(css);
});

test("the web theme defines every color for both schemes", () => {
  for (const name of [
    "background",
    "foreground",
    "primary",
    "border",
    "ring",
    "destructive",
  ]) {
    expect(css.match(new RegExp(`--${name}: `, "gu"))?.length).toBe(3);
  }
});
