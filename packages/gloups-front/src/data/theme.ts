import { gloupsColors, gloupsThemes } from "@gloups/ui/tokens";

const { light } = gloupsThemes;

const variables = {
  accent: gloupsColors.metricBlue,
  card: gloupsColors.cloudCard,
  charcoal: gloupsColors.charcoal,
  focus: gloupsColors.metricBlue,
  gold: gloupsColors.signalGold,
  green: gloupsColors.recoveryGreen,
  ink: light.ink,
  lilac: gloupsColors.sleepLilac,
  muted: light.muted,
  paper: gloupsColors.paperWarm,
  sky: gloupsColors.heroSky,
  surface: light.surface,
  white: gloupsColors.paperWhite,
} as const;

export const themeColor = variables.paper;

export const themeStyles = `:root {${Object.entries(variables)
  .map(([name, value]) => `--${name}: ${value};`)
  .join("")}}`;
