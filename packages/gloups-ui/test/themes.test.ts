import { expect, test } from "bun:test";
import path from "node:path";

import { css } from "../scripts/themes";
import { app, brand, overlay, ring, web } from "../src/tokens";

test("the web theme is written from the current tokens", async () => {
  const written = Bun.file(
    path.resolve(import.meta.dir, "../src/web-theme.css")
  );

  expect(await written.text()).toBe(css);
});

test.each([
  ["brand", brand],
  ["web.light", web.light],
  ["web.dark", web.dark],
  ["app.light", app.light],
  ["app.dark", app.dark],
  ["overlay", overlay],
  ["ring", ring],
])(
  "every colour of %s is written as CSS and native styles read it",
  (_name, palette) => {
    for (const [name, value] of Object.entries(palette)) {
      expect(value, name).toMatch(/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/u);
    }
  }
);

const channelsOf = (hex: string) =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);

/** A see-through colour as it looks over an opaque one. */
const over = (hex: string, fill: string) => {
  const alpha = hex.length > 7 ? Number.parseInt(hex.slice(7), 16) / 255 : 1;
  const below = channelsOf(fill);

  return channelsOf(hex).map(
    (channel, index) => channel * alpha + (below[index] ?? 0) * (1 - alpha)
  );
};

const luminance = (channels: readonly number[]) => {
  const [r = 0, g = 0, b = 0] = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  );

  return r * 0.2126 + g * 0.7152 + b * 0.0722;
};

const contrast = (text: string, fill: string) => {
  const values = [luminance(over(text, fill)), luminance(channelsOf(fill))];

  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
};

/** WCAG 2.2 AA: 4.5:1 for normal text, 3:1 for the outline of a control. */
const expectContrast = (
  pairs: readonly (readonly [string, string])[],
  least: number
) => {
  for (const [text, fill] of pairs) {
    expect(contrast(text, fill), `${text} on ${fill}`).toBeGreaterThanOrEqual(
      least
    );
  }
};

const [light = "", dark = ""] = css.split(
  "@media (prefers-color-scheme: dark)"
);

/** The colour behind a class such as `text-foreground`, or why it has none. */
const classColour = (block: string, name: string) => {
  const variable = new RegExp(
    `--color-${name}: var\\(--([\\w-]+)\\);`,
    "u"
  ).exec(css)?.[1];

  const value = new RegExp(`--${variable}: (#\\w+);`, "u").exec(block)?.[1];

  // Tailwind drops a class it has no colour for, and says nothing.
  if (variable === undefined || value === undefined) {
    throw new Error(`the theme gives ${name} no colour`);
  }

  return value;
};

// Read from the CSS, as my.gloups.app does, so that a role written under the
// wrong name fails too.
test.each([
  ["light", light, web.light],
  ["dark", dark, web.dark],
])(
  "my.gloups.app's text and focus ring stand out in %s",
  (_scheme, block, theme) => {
    const colour = (name: string) => classColour(block, name);
    const pair = ([text, fill]: readonly [string, string]) =>
      [colour(text), colour(fill)] as const;

    expect(colour("background")).toBe(theme.background);

    expectContrast(
      (
        [
          ["foreground", "page"],
          ["foreground", "background"],
          ["foreground", "card"],
          ["foreground", "secondary"],
          ["card-foreground", "card"],
          ["accent-foreground", "accent"],
          ["muted-foreground", "card"],
          ["destructive", "card"],
          ["primary", "card"],
          ["primary-foreground", "primary"],
          ["destructive-foreground", "destructive"],
        ] as const
      ).map(pair),
      4.5
    );

    expectContrast(
      (
        [
          ["ring", "page"],
          ["ring", "background"],
          ["ring", "card"],
        ] as const
      ).map(pair),
      3
    );

    expect([colour("border"), colour("input")]).toEqual([
      theme.border,
      theme.border,
    ]);
  }
);

test.each([
  ["light", app.light],
  ["dark", app.dark],
])("the app's text stands out in %s", (_scheme, theme) => {
  const texts = [
    theme.ink,
    theme.inkSecondary,
    theme.inkTertiary,
    theme.accentText,
    theme.danger,
    theme.proteinText,
    theme.carbText,
    theme.fatText,
    theme.fiberText,
    theme.positiveText,
  ];

  expectContrast(
    [
      ...texts.flatMap((text) => [
        [text, theme.background] as const,
        [text, theme.card] as const,
        [text, theme.surface] as const,
      ]),
      [theme.inkOnSurface, theme.surface],
      [theme.onPrimary, theme.primaryFill],
      [theme.onBand, theme.positive],
      [theme.onBand, theme.accent],
      [theme.onDanger, theme.danger],
      [theme.positiveText, theme.positiveSoft],
    ],
    4.5
  );
});

test.each([
  ["top", ring.cardTop],
  ["bottom", ring.cardDeep],
])("the ring card's text stands out at its %s", (_end, fill) => {
  expectContrast(
    [
      [ring.ink, fill],
      [ring.inkDim, fill],
      [ring.positive, fill],
    ],
    4.5
  );
});
