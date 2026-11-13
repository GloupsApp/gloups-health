import { t } from "@/i18n";

/**
 * The key is deliberately the same word everywhere: the theme colour, the day
 * summary field and, suffixed with G, the gram field on a meal and an item.
 */
export type MacroKey = "protein" | "carb" | "fat" | "fiber";

export interface Macro {
  key: MacroKey;
  /** Fits four to a row on the smallest phone. */
  short: string;
  label: string;
  what: string;
  where: string;
  /** Null for fibre: only part of it is absorbed, so no honest figure exists. */
  kcalPerG: number | null;
}

/** The words are read when used, so they follow the language the app speaks then. */
function macro(key: MacroKey, kcalPerG: number | null): Macro {
  return {
    kcalPerG,
    key,
    get label() {
      return t(`details.macros.${key}.label`);
    },
    get short() {
      return t(`details.macros.${key}.short`);
    },
    get what() {
      return t(`details.macros.${key}.what`);
    },
    get where() {
      return t(`details.macros.${key}.where`);
    },
  };
}

export const MACROS: readonly Macro[] = [
  macro("protein", 4),
  macro("carb", 4),
  macro("fat", 9),
  macro("fiber", null),
];
