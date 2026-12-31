import type { Language } from "@gloups/domain/rules/language";
import { createInstance } from "i18next";
import type { TFunction } from "i18next";

import { DEFAULT_LANGUAGE } from "./language.ts";
import { en } from "./locales/en";
import { fr } from "./locales/fr";

// The Hermes build the app ships has no `Intl.PluralRules`. i18next would then
// count as English does in every language, and French says "0 gramme".
Reflect.set(
  Intl,
  "PluralRules",
  class {
    readonly #isFrench: boolean;

    constructor(language: string) {
      this.#isFrench = language === "fr";
    }

    resolvedOptions() {
      return { pluralCategories: ["one", "other"] };
    }

    select(count: number) {
      return count === 1 || (this.#isFrench && Math.abs(count) < 2)
        ? "one"
        : "other";
    }
  }
);

const i18n = createInstance();

// Synchronous with `initAsync: false`: the first screen already has its words.
void i18n.init({
  fallbackLng: DEFAULT_LANGUAGE,
  initAsync: false,
  interpolation: { escapeValue: false },
  resources: { en: { translation: en }, fr: { translation: fr } },
  // An appliance with nothing to add has an empty detail. By default i18next
  // takes it for a missing one, and answers with the key.
  returnEmptyString: true,
  returnNull: false,
});

const words: Record<Language, TFunction> = {
  en: i18n.getFixedT("en"),
  fr: i18n.getFixedT("fr"),
};

/** The words for `key`: `t(h.reads.app.language, "common.close")`. */
export const t = (language: Language, ...args: Parameters<TFunction>): string =>
  words[language](...args);
