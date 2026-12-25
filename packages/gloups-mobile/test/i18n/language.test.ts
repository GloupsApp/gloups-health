import { describe, expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Str from "effect/String";

import { speechOf } from "../../src/i18n/language.ts";

/** A phone reading these languages, in this order. */
const phone = (...tags: readonly string[]) =>
  Arr.map(tags, (tag) => ({
    languageCode: Str.split(tag, "-")[0],
    languageTag: tag,
  }));

describe("the phone's language", () => {
  it.each([
    ["speaks French to a French phone", ["fr-FR"], "fr"],
    ["defaults to English for one it does not speak", ["de-DE"], "en"],
    ["takes the first it speaks", ["de-DE", "fr-CA", "en-US"], "fr"],
    ["defaults to English without any", [], "en"],
  ])("%s", (_, tags, language) => {
    const speech = speechOf({ choice: "system", phone: phone(...tags) });

    expect(speech.language).toBe(language);
  });

  it("gives way to a choice in the settings", () => {
    const speech = speechOf({ choice: "en", phone: phone("fr-FR") });

    expect(speech).toStrictEqual({ language: "en", locale: "en-US" });
  });
});

describe("the formatting locale", () => {
  it("keeps the phone's region when it speaks the language", () => {
    const { locale } = speechOf({
      choice: "en",
      phone: phone("fr-FR", "en-GB"),
    });

    expect(locale).toBe("en-GB");
  });

  it("falls back to a default region otherwise", () => {
    const { locale } = speechOf({ choice: "fr", phone: phone("de-DE") });

    expect(locale).toBe("fr-FR");
  });
});
