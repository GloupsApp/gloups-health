import { getLocales } from "expo-localization";
import type { Locale } from "expo-localization";

/** The languages the app is written in. English is the default for everyone else. */
export const LANGUAGES = ["en", "fr"] as const;

export type Language = (typeof LANGUAGES)[number];

/** What the person picked in the settings: their phone's language, or one of ours. */
export type LanguageChoice = "system" | Language;

export const DEFAULT_LANGUAGE: Language = "en";

/** A region to format dates and numbers with when the phone's own does not speak the language. */
const DEFAULT_REGION: Record<Language, string> = { en: "en-US", fr: "fr-FR" };

function isLanguage(value: string | null | undefined): value is Language {
  return (LANGUAGES as readonly string[]).includes(value ?? "");
}

/** The phone’s languages, in its order; none without the native module, as in tests. */
function phoneLocales(): readonly Pick<
  Locale,
  "languageCode" | "languageTag"
>[] {
  try {
    return getLocales();
  } catch {
    return [];
  }
}

export function isLanguageChoice(
  value: string | null | undefined
): value is LanguageChoice {
  return value === "system" || isLanguage(value);
}

/**
 * The first of the phone's languages the app speaks, in the phone's order, so
 * someone reading German then French gets French. iOS already narrows this to
 * the app's own language when one is set for Gloups in the system settings.
 */
export function systemLanguage(locales = phoneLocales()): Language {
  return (
    locales.map((locale) => locale.languageCode).find(isLanguage) ??
    DEFAULT_LANGUAGE
  );
}

export function resolveLanguage(
  choice: LanguageChoice,
  locales = phoneLocales()
): Language {
  return choice === "system" ? systemLanguage(locales) : choice;
}

/**
 * The BCP-47 tag dates and numbers are formatted with: the phone's own region
 * when it speaks this language ("en-GB" writes 10 November), our default otherwise.
 */
export function formattingLocale(
  language: Language,
  locales = phoneLocales()
): string {
  return (
    locales.find((locale) => locale.languageCode === language)?.languageTag ??
    DEFAULT_REGION[language]
  );
}
