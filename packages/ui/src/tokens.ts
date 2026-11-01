// Ported without color changes from GloupsApp/gloups, design/colors.ts.
// Source revision: c7892216d1f97a138d4f9b2249f987742489be74.
export const gloupsColors = {
  bodyGray: "#747679",
  charcoal: "#1f2025",
  cloudCard: "#ebf0f8",
  coralSignal: "#ffab94",
  heroSky: "#d2e5ff",
  ink: "#222326",
  metricBlue: "#415eee",
  paperWarm: "#fff9ee",
  paperWhite: "#ffffff",
  recoveryGreen: "#31ce01",
  signalGold: "#ffca00",
  sleepLilac: "#b9a6ff",
} as const;

export const gloupsThemes = {
  dark: {
    accent: "#f2f4fa",
    accentSurface: "#282c39",
    background: "#16171c",
    border: "#3a3e4b",
    carbs: gloupsColors.signalGold,
    danger: "#ffb4aa",
    fats: "#cbbdff",
    ink: "#f7f8fc",
    muted: "#aeb3c1",
    protein: "#91a5ff",
    surface: "#22242c",
  },
  light: {
    accent: gloupsColors.charcoal,
    accentSurface: gloupsColors.cloudCard,
    background: gloupsColors.paperWhite,
    border: "#e1e5ef",
    carbs: gloupsColors.signalGold,
    danger: "#b32635",
    fats: gloupsColors.sleepLilac,
    ink: gloupsColors.ink,
    muted: "#626773",
    protein: gloupsColors.metricBlue,
    surface: "#f6f7fb",
  },
} as const;

export const gloupsPageGradientColors = {
  dark: [`${gloupsColors.heroSky}0a`, `${gloupsColors.paperWarm}08`],
  light: [gloupsColors.heroSky, gloupsColors.paperWarm],
} as const;

export const gloupsGradients = {
  sunrise: `linear-gradient(180deg, ${gloupsPageGradientColors.light[0]}, ${gloupsPageGradientColors.light[1]})`,
} as const;

export const gloupsPageThemes = {
  dark: {
    background: gloupsThemes.dark.background,
    backgroundGradient: `linear-gradient(180deg, ${gloupsPageGradientColors.dark[0]}, ${gloupsPageGradientColors.dark[1]})`,
  },
  light: {
    background: gloupsColors.heroSky,
    backgroundGradient: gloupsGradients.sunrise,
  },
} as const;

export const gloupsCardThemes = {
  dark: {
    background: gloupsThemes.dark.surface,
    border: `${gloupsColors.paperWhite}14`,
    contactShadow: `${gloupsColors.charcoal}66`,
    shadow: `${gloupsColors.charcoal}80`,
  },
  light: {
    background: gloupsColors.paperWhite,
    border: `${gloupsColors.paperWhite}e6`,
    contactShadow: `${gloupsColors.charcoal}08`,
    shadow: `${gloupsColors.charcoal}14`,
  },
} as const;

export type GloupsColorScheme = keyof typeof gloupsThemes;

export type GloupsTheme = (typeof gloupsThemes)[GloupsColorScheme];

// Compatibility palette for existing screens that explicitly use light surfaces.
export const colors = {
  background: gloupsThemes.light.background,
  // Existing fields use this as their interactive outline, not a divider.
  border: gloupsThemes.light.muted,
  surface: gloupsThemes.light.surface,
  text: gloupsThemes.light.ink,
} as const;
