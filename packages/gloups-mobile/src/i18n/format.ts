import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import { dual } from "effect/Function";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

/**
 * Writes a value for whoever reads it, by default in a language:
 * `formatKcal(1270, "fr")`, or `formatKcal("fr")` to map over many.
 */
export interface Written<A, Reader = Language, Out = string> {
  (reader: Reader): (value: A) => Out;
  (value: A, reader: Reader): Out;
}

/** Formatters are costly to build: one per locale and options, kept. */
const dateFormats = new Map<string, Intl.DateTimeFormat>();
let zoneOfFormats = "";

/** Lets go of the formatters made in another time zone: they keep the one they were made in. */
export const formatIn = (zone: string): void => {
  if (zone !== zoneOfFormats) {
    zoneOfFormats = zone;
    dateFormats.clear();
  }
};

/** The date formatter of a locale such as "fr-FR". */
export const dateFormat: Written<
  Intl.DateTimeFormatOptions,
  string,
  Intl.DateTimeFormat
> = dual(2, (options: Intl.DateTimeFormatOptions, locale: string) => {
  const key = `${locale}|${Arr.join(Arr.map(Rec.toEntries<string, unknown>({ ...options }), String), "|")}`;
  const known = dateFormats.get(key);

  if (known !== undefined) {
    return known;
  }

  const format = new Intl.DateTimeFormat(locale, options);
  dateFormats.set(key, format);

  return format;
});

/** "12 480" for "fr-FR", "12,480" for "en-US". */
export const formatNumber: Written<number, string> = dual(
  2,
  (value: number, locale: string) => value.toLocaleString(locale)
);

/** "72,5" in French, "72.5" in English, with no grouping: for figures a person types or reads in a line. */
export const formatDecimal: Written<number | string> = dual(
  2,
  (value: number | string, language: Language) => {
    const text = String(value);

    return language === "fr" ? Str.replace(text, ".", ",") : text;
  }
);

/** A figure as it was typed: with a comma or a point, whichever their keyboard has. */
export const readDecimal = (text: string): number =>
  Number(Str.replace(text, ",", "."));
