import { sorted } from "@/lib/sorted";

import { lightTheme, darkTheme } from "./tokens";

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = Number.parseInt(hex.slice(at, at + 2), 16) / 255;

    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const [light, dark] = sorted([luminance(a), luminance(b)], (x, y) => y - x);

  return (light + 0.05) / (dark + 0.05);
};

describe("themes", () => {
  it("carries the same token names in both modes", () => {
    expect(sorted(Object.keys(darkTheme.color))).toEqual(
      sorted(Object.keys(lightTheme.color))
    );
  });

  it("uses a warm cream background in light mode and a warm near-black in dark mode", () => {
    expect(lightTheme.color.background).toBe("#F5F0E8");
    expect(darkTheme.color.background).toBe("#17110D");
  });

  it("keeps the filled primary identical in both modes so white text stays readable", () => {
    expect(lightTheme.color.primaryFill).toBe(darkTheme.color.primaryFill);
    expect(
      contrast(lightTheme.color.primaryFill, lightTheme.color.onPrimary)
    ).toBeGreaterThanOrEqual(4.5);
  });

  it.each([lightTheme, darkTheme])(
    "reads every text colour at 4.5:1 on card and surface ($mode)",
    (theme) => {
      const {
        card,
        surface,
        ink,
        inkSecondary,
        inkTertiary,
        accentText,
        danger,
        proteinText,
        carbText,
        fatText,
        fiberText,
        positiveText,
      } = theme.color;

      for (const colour of [
        ink,
        inkSecondary,
        inkTertiary,
        accentText,
        danger,
        proteinText,
        carbText,
        fatText,
        fiberText,
        positiveText,
      ]) {
        expect(contrast(colour, card)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(colour, surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  );
});
