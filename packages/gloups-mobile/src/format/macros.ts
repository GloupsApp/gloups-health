import type { Language } from "@gloups/domain/rules/language";

import { t } from "../i18n/index.ts";

/**
 * The key is deliberately the same word everywhere: the theme colour, the day
 * summary field and, suffixed with G, the gram field on a meal and an item.
 */
export type MacroKey = "protein" | "carb" | "fat" | "fiber";

export interface Macro {
  readonly key: MacroKey;
  /** Fits four to a row on the smallest phone. */
  readonly short: (language: Language) => string;
  readonly label: (language: Language) => string;
  readonly what: (language: Language) => string;
  readonly where: (language: Language) => string;
  /** Null for fibre: only part of it is absorbed, so no honest figure exists. */
  readonly kcalPerG: number | null;
}

const macro = (key: MacroKey, kcalPerG: number | null): Macro => ({
  kcalPerG,
  key,
  label: (language) => t(language, `details.macros.${key}.label`),
  short: (language) => t(language, `details.macros.${key}.short`),
  what: (language) => t(language, `details.macros.${key}.what`),
  where: (language) => t(language, `details.macros.${key}.where`),
});

export const MACROS: readonly Macro[] = [
  macro("protein", 4),
  macro("carb", 4),
  macro("fat", 9),
  macro("fiber", null),
];
