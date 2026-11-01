import { mock, test } from "bun:test";
import assert from "node:assert/strict";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ReactNativeWeb from "react-native-web";

// Use the real web adapter, matching a web consumer's bundler alias.
mock.module("react-native", () => ReactNativeWeb);

const { Button, buttonThemes, Heading } = await import("@gloups/ui");

test("the compiled UI package renders an accessible heading through React Native Web", () => {
  const html = renderToStaticMarkup(
    createElement(Heading, { testID: "account-heading" }, "Your account")
  );

  assert.match(html, /role="heading"/u);
  assert.match(html, /data-testid="account-heading"/u);
  assert.match(html, /Your account/u);
});

test("the compiled button exposes its action and disabled state through the web adapter", () => {
  const html = renderToStaticMarkup(
    createElement(Button, {
      disabled: true,
      label: "Save changes",
      onPress: () => {},
      testID: "save-button",
    })
  );

  assert.match(html, /role="button"/u);
  assert.match(html, /aria-label="Save changes"/u);
  assert.match(html, /aria-disabled="true"/u);
  assert.match(html, /data-testid="save-button"/u);
});

test("a pending button announces progress and cannot be activated", () => {
  const html = renderToStaticMarkup(
    createElement(Button, {
      label: "Save changes",
      loading: true,
      loadingLabel: "Saving changes…",
      onPress: () => {},
    })
  );

  assert.match(html, /aria-label="Saving changes…"/u);
  assert.match(html, /aria-busy="true"/u);
  assert.match(html, /aria-disabled="true"/u);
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

test("button foregrounds meet normal-text contrast in both appearances", () => {
  for (const palette of Object.values(buttonThemes)) {
    for (const [foreground, background] of [
      [palette.onPrimary, palette.primary],
      [palette.onDestructive, palette.destructive],
      [palette.primary, palette.surface],
      [palette.destructive, palette.surface],
      [palette.muted, palette.surface],
      [palette.text, palette.surface],
    ] as const) {
      const values = [luminance(foreground), luminance(background)];

      const contrast =
        (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);

      assert.ok(
        contrast >= 4.5,
        `${foreground} on ${background}: ${contrast.toFixed(2)}:1`
      );
    }
  }
});
