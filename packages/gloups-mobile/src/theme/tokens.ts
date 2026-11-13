import type { TextStyle } from "react-native";

export interface Theme {
  mode: "light" | "dark";
  color: {
    background: string;
    card: string;
    surface: string;
    line: string;
    track: string;
    ink: string;
    inkSecondary: string;
    inkTertiary: string;
    inkOnSurface: string;
    accentText: string;
    accent: string;
    primaryFill: string;
    danger: string;
    protein: string;
    carb: string;
    fat: string;
    fiber: string;
    /** Macro colours dark enough for text on card and surface. */
    proteinText: string;
    carbText: string;
    fatText: string;
    fiberText: string;
    positive: string;
    positiveSoft: string;
    positiveText: string;
    onPrimary: string;
    /** Text on a macro or score fill (positive, carb, protein). */
    onBand: string;
  };
  overlay: typeof overlay;
  radius: typeof radius;
  space: typeof space;
  text: typeof text;
  font: typeof font;
}

/**
 * Baloo 2 for titles and big figures, the system font for reading:
 * spread into a style, `{ ...theme.font.bodyHeavy, fontSize: 15 }`.
 * A loaded family carries its own weight, so the Baloo entries set none.
 */
const font = {
  body: { fontWeight: "400" },
  bodyBold: { fontWeight: "500" },
  bodyHeavy: { fontWeight: "600" },
  display: { fontFamily: "Baloo2_700Bold" },
  displayHeavy: { fontFamily: "Baloo2_800ExtraBold" },
  /** SF Pro Rounded, for small figures. */
  rounded: { fontFamily: "ui-rounded", fontWeight: "700" },
} satisfies Record<string, TextStyle>;

const radius = { card: 26, control: 999, pill: 999, sheet: 34, tile: 12 };

const space = {
  lg: 16,
  md: 12,
  screen: 16,
  sm: 8,
  xl: 22,
  xs: 4,
  xxl: 32,
  xxs: 2,
};

/**
 * Font, size and line height that go together, on the iOS text styles. Colour stays with the caller.
 * Baloo's glyphs stand taller than SF's: its line heights run at 1.25 of the size.
 */
const text = {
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
} satisfies Record<string, TextStyle>;

/** The camera, scanner and photo viewer stay dark whatever the system mode. */
const overlay = {
  backdrop: "rgba(0, 0, 0, 0.35)",
  camera: "#000000",
  card: "rgba(255, 255, 255, 0.97)",
  /** The fill of dark glass where glass is off: white content stays readable over any picture. */
  glass: "rgba(0, 0, 0, 0.55)",
  ink: "#0B0B0C",
  inkDim: "#636366",
  onGlass: "#FFFFFF",
  onGlassDim: "rgba(255, 255, 255, 0.72)",
  scrim: "rgba(0, 0, 0, 0.5)",
};

export const lightTheme: Theme = {
  color: {
    accent: "#E07A35",
    accentText: "#A44E16",
    background: "#F5F0E8",
    carb: "#E8A93A",
    carbText: "#8A5A00",
    card: "#FFFDFA",
    danger: "#C4000F",
    fat: "#2BA88F",
    fatText: "#14735F",
    fiber: "#8E6CE0",
    fiberText: "#6A45C4",
    ink: "#2A2019",
    inkOnSurface: "#4A3D33",
    inkSecondary: "#6B5E52",
    inkTertiary: "#6B5E52",
    line: "#E6DCCD",
    onBand: "#2A2019",
    onPrimary: "#FFFFFF",
    positive: "#34C759",
    positiveSoft: "#E2F5E7",
    positiveText: "#1B7331",
    primaryFill: "#B85A1B",
    protein: "#3A7BF2",
    proteinText: "#1F5FCC",
    surface: "#EEE6DA",
    track: "#EAE1D4",
  },
  font,
  mode: "light",
  overlay,
  radius,
  space,
  text,
};

export const darkTheme: Theme = {
  color: {
    accent: "#FF9A57",
    accentText: "#FFB27F",
    background: "#17110D",
    carb: "#F5BE55",
    carbText: "#F5BE55",
    card: "#241A14",
    danger: "#FF6961",
    fat: "#3CC4A8",
    fatText: "#3CC4A8",
    fiber: "#A88BF0",
    fiberText: "#A88BF0",
    ink: "#FBF4EA",
    inkOnSurface: "#EDE3D8",
    inkSecondary: "#B3A497",
    inkTertiary: "#B3A497",
    line: "#3D3027",
    onBand: "#17110D",
    onPrimary: "#FFFFFF",
    positive: "#30D158",
    positiveSoft: "#13291A",
    positiveText: "#30D158",
    primaryFill: "#B85A1B",
    protein: "#5B95FF",
    proteinText: "#5B95FF",
    surface: "#33271F",
    track: "#43352B",
  },
  font,
  mode: "dark",
  overlay,
  radius,
  space,
  text,
};
