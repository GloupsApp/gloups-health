import type * as Native from "@effect/ui-native/Native";

type Styles = Readonly<Record<string, Native.TextStyle>>;

/**
 * Baloo 2 for titles and big figures, the system font for reading. A Baloo
 * family carries its own weight, so those set none.
 */
export const font = {
  body: { fontWeight: "400" },
  bodyBold: { fontWeight: "500" },
  bodyHeavy: { fontWeight: "600" },
  display: { fontFamily: "Baloo2-Bold" },
  displayHeavy: { fontFamily: "Baloo2-ExtraBold" },
  /** The system's rounded face on iOS, for small figures. */
  rounded: { fontFamily: "ui-rounded", fontWeight: "700" },
} as const satisfies Styles;

/**
 * Font, size and line height that go together, on the iOS text styles. Baloo's
 * glyphs stand taller than the system's: its lines run at 1.25 of the size.
 */
export const text = {
  body: { ...font.body, fontSize: 17, lineHeight: 22 },
  bodyStrong: { ...font.bodyHeavy, fontSize: 17, lineHeight: 22 },
  button: { ...font.bodyHeavy, fontSize: 17, lineHeight: 22 },
  caption: { ...font.body, fontSize: 13, lineHeight: 18 },
  eyebrow: {
    ...font.bodyHeavy,
    fontSize: 13,
    letterSpacing: 0.5,
    lineHeight: 18,
    textTransform: "uppercase",
  },
  figure: { ...font.display, fontSize: 20, lineHeight: 25 },
  figureLarge: { ...font.displayHeavy, fontSize: 34, lineHeight: 42 },
  heading: { ...font.display, fontSize: 22, lineHeight: 28 },
  label: { ...font.bodyHeavy, fontSize: 15, lineHeight: 20 },
  meta: { ...font.bodyHeavy, fontSize: 13, lineHeight: 18 },
  title: { ...font.displayHeavy, fontSize: 34, lineHeight: 42 },
} as const satisfies Styles;

export type TextStyle = keyof typeof text;

/**
 * How many times its size each style grows at the most, for someone who asks
 * for larger text. As with iOS's own, a title that is large already grows less.
 * Past this, the words of a phone's screen no longer fit on their line.
 */
export const LARGEST = {
  body: 2.6,
  bodyStrong: 2.6,
  button: 2.6,
  caption: 2.6,
  eyebrow: 2.4,
  figure: 2.4,
  figureLarge: 1.75,
  heading: 2.4,
  label: 2.6,
  meta: 2.6,
  title: 1.75,
} as const satisfies Readonly<Record<TextStyle, number>>;

/** The same for the words of a bar, which stays one line high. */
export const LARGEST_IN_BAR = 1.3;
