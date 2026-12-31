import { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** What the person picked in the settings: their phone's language, or one of ours. */
export const LanguageChoice = Schema.Literals(["system", ...Language.literals]);
export type LanguageChoice = typeof LanguageChoice.Type;

/** One of the phone's languages, as `ExpoLocalization` lists them. */
interface PhoneLocale {
  readonly languageCode: string | null;
  readonly languageTag: string;
}

/** What the app speaks, and the BCP-47 tag it formats dates and numbers with. */
export interface Speech {
  readonly language: Language;
  readonly locale: string;
}

/** The same, for a time of the day. */
export interface Clock extends Speech {
  /** Whether the phone's clock goes on to 24. No language or region says it. */
  readonly hours24: boolean;
}

/** For whoever reads a language the app does not speak. */
export const DEFAULT_LANGUAGE: Language = "en";

/** A region to format with when the phone's own does not speak the language. */
const DEFAULT_REGION: Record<Language, string> = { en: "en-US", fr: "fr-FR" };

/**
 * The first of the phone's languages the app speaks, in the phone's order, so
 * someone reading German then French gets French. iOS already narrows this to
 * the app's own language when one is set for Gloups in the system settings.
 */
const systemLanguage = (phone: readonly PhoneLocale[]): Language =>
  Arr.findFirst(
    Arr.map(phone, (locale) => locale.languageCode),
    Schema.is(Language)
  ).pipe(Option.getOrElse(() => DEFAULT_LANGUAGE));

/**
 * What the app speaks to someone who chose `choice`, on a phone that reads
 * `phone`. The phone's own region is kept when it speaks that language
 * ("en-GB" writes 10 November).
 */
export const speechOf = ({
  choice,
  phone,
}: {
  readonly choice: LanguageChoice;
  readonly phone: readonly PhoneLocale[];
}): Speech => {
  const language = choice === "system" ? systemLanguage(phone) : choice;

  return {
    language,
    locale: Arr.findFirst(
      phone,
      (locale) => locale.languageCode === language
    ).pipe(
      Option.map((locale) => locale.languageTag),
      Option.getOrElse(() => DEFAULT_REGION[language])
    ),
  };
};
