import { expect, it } from "@effect/vitest";

import { coveredBelow } from "../../src/kit/keyboard.ts";

const insets = { bottom: 48, left: 0, right: 0, top: 24 };

it.each([
  ["ios", 0, 48],
  ["ios", 300, 300],
  ["android", 0, 48],
  // Its keyboard does not count the bar the app goes under.
  ["android", 300, 348],
] as const)("on %s, a keyboard of %d covers %d", (os, keyboard, covered) => {
  expect(coveredBelow({ app: { insets, os }, keyboard })).toBe(covered);
});
