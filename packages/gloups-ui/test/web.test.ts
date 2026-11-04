import { mock, test } from "bun:test";
import assert from "node:assert/strict";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ReactNativeWeb from "react-native-web";

// Use the real web adapter, matching a web consumer's bundler alias.
mock.module("react-native", () => ReactNativeWeb);

const ui = await import("@gloups/ui");
const expoUI = await import("@expo/ui");
const { Button, gloupsThemes, Host, Text, TextInput } = ui;

test("the compiled public package preserves every Expo universal export identity", () => {
  const publicExports = new Map(Object.entries(ui));

  for (const [name, value] of Object.entries(expoUI)) {
    assert.equal(publicExports.get(name), value, name);
  }
});

test("a themed Host renders an upstream disabled Button through the web adapter", () => {
  const html = renderToStaticMarkup(
    createElement(
      Host,
      {
        colorScheme: "dark",
        ignoreSafeArea: "all",
        matchContents: true,
        seedColor: gloupsThemes.dark.accent,
        testID: "action-host",
      },
      createElement(Button, {
        disabled: true,
        label: "Save changes",
        onPress: () => {},
        testID: "save-button",
        variant: "outlined",
      })
    )
  );

  assert.match(html, /role="button"/u);
  assert.match(html, /Save changes/u);
  assert.match(html, /aria-disabled="true"/u);
  assert.match(html, /data-theme="dark"/u);
  assert.match(html, /data-testid="action-host"/u);
  assert.match(html, /data-testid="save-button"/u);
});

test("upstream text and input props remain usable through the compiled export", () => {
  const html = renderToStaticMarkup(
    createElement(
      Host,
      { ignoreSafeArea: "all" },
      createElement(Text, null, "Account name"),
      createElement(TextInput, {
        accessibilityLabel: "Account name",
        defaultValue: "Sample account",
        editable: false,
      })
    )
  );

  assert.match(html, /Account name/u);
  assert.match(html, /aria-label="Account name"/u);
  assert.match(html, /Sample account/u);
  assert.match(html, /readonly=""/iu);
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

      assert.ok(
        contrast >= 4.5,
        `${foreground} on ${background}: ${contrast.toFixed(2)}:1`
      );
    }
  }
});
