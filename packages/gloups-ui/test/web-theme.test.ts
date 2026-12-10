import { expect, test } from "bun:test";
import path from "node:path";

import { css } from "../scripts/web-theme";
import { gloupsThemes } from "../src/tokens";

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

const luminance = (hex: string) => {
  const channels = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;

    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });

  return (
    (channels[0] ?? 0) * 0.2126 +
    (channels[1] ?? 0) * 0.7152 +
    (channels[2] ?? 0) * 0.0722
  );
};

test("Gloups semantic text pairs retain normal-text contrast in both appearances", () => {
  for (const palette of Object.values(gloupsThemes)) {
    for (const [foreground, background] of [
      [palette.background, palette.accent],
      [palette.accent, palette.surface],
      [palette.danger, palette.surface],
      [palette.muted, palette.surface],
      [palette.ink, palette.surface],
    ] as const) {
      const values = [luminance(foreground), luminance(background)];

      const contrast =
        (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);

      expect(
        contrast,
        `${foreground} on ${background}: ${contrast.toFixed(2)}:1`
      ).toBeGreaterThanOrEqual(4.5);
    }
  }
});
