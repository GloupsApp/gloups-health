import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { create } from "zustand";

import { shareLanguage } from "@/lib/widget";

import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  formattingLocale,
  isLanguageChoice,
  resolveLanguage,
} from "./language";
import type { Language, LanguageChoice } from "./language";
import { en } from "./locales/en";
import { fr } from "./locales/fr";

export { LANGUAGES, type Language, type LanguageChoice } from "./language";

const CHOICE_KEY = "gloups.language";

interface ChoiceStorage {
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string): void;
}

/**
 * Read synchronously, so the first screen is already in the right language.
 * Resolved lazily: the SQLite store only exists in a device build.
 */
function choiceStorage(): ChoiceStorage | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require("expo-sqlite/kv-store") as { Storage: ChoiceStorage })
      .Storage;
  } catch {
    return null;
  }
}

function storedChoice(): LanguageChoice {
  try {
    const stored = choiceStorage()?.getItemSync(CHOICE_KEY);

    return isLanguageChoice(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

const initialChoice = storedChoice();

export const i18n = i18next.createInstance();

void i18n.use(initReactI18next).init({
  fallbackLng: DEFAULT_LANGUAGE,
  initAsync: false,
  interpolation: { escapeValue: false },
  lng: resolveLanguage(initialChoice),
  resources: { en: { translation: en }, fr: { translation: fr } },
  returnNull: false,
  supportedLngs: [...LANGUAGES],
});

shareLanguage(resolveLanguage(initialChoice));

/** For code outside React: stores, alerts, notifications. Components use `useTranslation`. */
export const t = i18n.t.bind(i18n);

interface LanguageState {
  choice: LanguageChoice;
  language: Language;
  /** The tag Intl formats with, such as "fr-FR" or "en-GB". */
  locale: string;
  setChoice: (choice: LanguageChoice) => void;
}

export const useLanguageStore = create<LanguageState>((set) => ({
  choice: initialChoice,
  language: resolveLanguage(initialChoice),
  locale: formattingLocale(resolveLanguage(initialChoice)),
  setChoice: (choice) => {
    try {
      choiceStorage()?.setItemSync(CHOICE_KEY, choice);
    } catch {
      // Not remembered: the choice still holds until the app closes.
    }

    const language = resolveLanguage(choice);
    void i18n.changeLanguage(language);
    shareLanguage(language);
    set({ choice, language, locale: formattingLocale(language) });
  },
}));

/** The language the app speaks right now. */
export function currentLanguage(): Language {
  return useLanguageStore.getState().language;
}

/** The tag Intl formats dates and numbers with right now. */
export function currentLocale(): string {
  return useLanguageStore.getState().locale;
}
