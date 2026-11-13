import { currentLocale, useLanguageStore } from "./index";

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/**
 * A date formatter in the app's current language, built once per language and
 * options. Call it where the date is formatted, not at module load: the
 * language can change while the app runs.
 */
export function dateFormat(
  options: Intl.DateTimeFormatOptions,
  locale: string = currentLocale()
): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = dateFormats.get(key);

  if (format === undefined) {
    format = new Intl.DateTimeFormat(locale, options);
    dateFormats.set(key, format);
  }

  return format;
}

/** "12 480" in French, "12,480" in English. */
export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  locale: string = currentLocale()
): string {
  return value.toLocaleString(locale, options);
}

/** The formatting locale, re-rendering the component when the language changes. */
export function useLocale(): string {
  return useLanguageStore((state) => state.locale);
}

/** "72,5" in French, "72.5" in English, with no grouping: for figures a person types or reads in a line. */
export function formatDecimal(value: number | string): string {
  const text = String(value);

  return useLanguageStore.getState().language === "fr"
    ? text.replace(".", ",")
    : text;
}
