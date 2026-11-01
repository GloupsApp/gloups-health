import { gloupsColors, gloupsThemes } from "./tokens";

export const buttonThemes = {
  dark: {
    background: gloupsThemes.dark.background,
    border: gloupsThemes.dark.muted,
    destructive: gloupsThemes.dark.danger,
    disabled: gloupsThemes.dark.accentSurface,
    muted: gloupsThemes.dark.muted,
    onDestructive: gloupsThemes.dark.background,
    onDisabled: gloupsThemes.dark.muted,
    onPrimary: gloupsThemes.dark.background,
    primary: gloupsThemes.dark.accent,
    surface: gloupsThemes.dark.surface,
    text: gloupsThemes.dark.ink,
  },
  light: {
    background: gloupsThemes.light.background,
    border: gloupsThemes.light.muted,
    destructive: gloupsThemes.light.danger,
    disabled: gloupsThemes.light.accentSurface,
    muted: gloupsThemes.light.muted,
    onDestructive: gloupsColors.paperWhite,
    onDisabled: gloupsThemes.light.muted,
    onPrimary: gloupsColors.paperWhite,
    primary: gloupsThemes.light.accent,
    surface: gloupsThemes.light.surface,
    text: gloupsThemes.light.ink,
  },
} as const;
