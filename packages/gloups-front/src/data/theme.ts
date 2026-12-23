import { brand, web } from "@gloups/ui/tokens";

const variables = {
  accent: brand.metricBlue,
  card: brand.cloudCard,
  charcoal: brand.charcoal,
  focus: brand.metricBlue,
  gold: brand.signalGold,
  green: brand.recoveryGreen,
  ink: brand.ink,
  lilac: brand.sleepLilac,
  muted: web.light.muted,
  paper: brand.paperWarm,
  sky: brand.heroSky,
  surface: brand.mist,
  white: brand.paperWhite,
} as const;

export const themeColor = variables.paper;

export const themeStyles = `:root {${Object.entries(variables)
  .map(([name, value]) => `--${name}: ${value};`)
  .join("")}}`;
