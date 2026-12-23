import { expect, it } from "@effect/vitest";
import { afterEach, vi } from "vitest";

import { floatingBottom, floatingCover } from "../../src/kit/floating.ts";

const insets = { bottom: 24, left: 0, right: 0, top: 0 };

afterEach(() => {
  vi.unstubAllGlobals();
});

it("floats over each platform's tab bar", () => {
  expect([
    floatingBottom({ insets, os: "ios" }),
    floatingBottom({ insets, os: "android" }),
  ]).toStrictEqual([83, 114]);
});

it("covers the end of a page only where the tab bar cannot carry it", () => {
  const before = floatingCover();
  vi.stubGlobal("expo", {
    modules: { ExpoGlassEffect: { isGlassEffectAPIAvailable: true } },
  });

  expect([before, floatingCover()]).toStrictEqual([62, 0]);
});
