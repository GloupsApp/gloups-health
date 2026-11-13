import { formattingLocale, resolveLanguage, systemLanguage } from "./language";

/** A phone reading these languages, in this order. */
function phone(...tags: string[]) {
  return tags.map((tag) => ({
    languageTag: tag,
    languageCode: tag.split("-")[0] ?? null,
  }));
}

describe("systemLanguage", () => {
  it("speaks French to a French phone", () => {
    const locales = phone("fr-FR");
    expect(systemLanguage(locales)).toBe("fr");
  });

  it("defaults to English for a language the app does not speak", () => {
    const locales = phone("de-DE");
    expect(systemLanguage(locales)).toBe("en");
  });

  it("takes the first language it speaks, in the phone order", () => {
    const locales = phone("de-DE", "fr-CA", "en-US");
    expect(systemLanguage(locales)).toBe("fr");
  });
});

describe("resolveLanguage", () => {
  it("lets a choice in the settings override the phone", () => {
    const locales = phone("fr-FR");
    expect(resolveLanguage("en", locales)).toBe("en");
    expect(resolveLanguage("system", locales)).toBe("fr");
  });
});

describe("formattingLocale", () => {
  it("keeps the phone region when it speaks the language", () => {
    const locales = phone("en-GB");
    expect(formattingLocale("en", locales)).toBe("en-GB");
  });

  it("falls back to a default region otherwise", () => {
    const locales = phone("de-DE");
    expect(formattingLocale("en", locales)).toBe("en-US");
    expect(formattingLocale("fr", locales)).toBe("fr-FR");
  });
});
