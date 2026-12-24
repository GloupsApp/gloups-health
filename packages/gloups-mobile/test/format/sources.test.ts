import { expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

import {
  type Figure,
  pageOf,
  SECTIONS,
  SOURCES,
} from "../../src/format/sources.ts";
import { t } from "../../src/i18n/index.ts";
import { en } from "../../src/i18n/locales/en/index.ts";

const LANGUAGES = ["en", "fr"] as const;
const figures: readonly Figure[] = Arr.flatMap(SECTIONS, (section) => [
  ...section.figures,
]);
const ids = Arr.map(Rec.toEntries(SOURCES), ([id]) => id);

/** Every page, in each language it was written in. */
const pages = Arr.dedupe(
  Arr.flatMap(ids, (id) =>
    Arr.map(LANGUAGES, (language) => pageOf({ id, language }))
  )
);

it("gives every address once, and only over https", () => {
  const urls = Arr.map(pages, ({ url }) => url);

  expect(Arr.filter(urls, (url) => !Str.startsWith("https://")(url))).toEqual(
    []
  );
  expect(new Set(urls).size).toBe(urls.length);
  expect(new Set(Arr.map(pages, ({ name }) => name)).size).toBe(pages.length);
});

it("uses every source, and none twice for one figure", () => {
  const used = Arr.flatMap(figures, ({ sources }) => [...sources]);

  expect(new Set(used)).toStrictEqual(new Set(ids));
  expect(
    Arr.filter(figures, ({ sources }) => new Set(sources).size < sources.length)
  ).toEqual([]);
});

it("explains every figure once, in both languages, with nothing left to fill", () => {
  const told = Rec.keys(en.details.sources.figures);

  expect(
    Arr.filter(told, (key) => !Arr.some(figures, (one) => one.key === key))
  ).toEqual([]);

  for (const language of LANGUAGES) {
    const words = Arr.flatMap(figures, (one) => [
      one.title(language),
      one.words(language),
    ]);
    expect(new Set(words).size).toBe(words.length);
    expect(
      Arr.filter(words, (one) => /\{\{|undefined|NaN|details\./u.test(one))
    ).toEqual([]);
  }
});

it("says of a figure with no source that it is ours", () => {
  expect(
    Arr.filter(figures, ({ ours, sources }) => sources.length === 0 && !ours)
  ).toEqual([]);
});

const saysOf = (key: string) =>
  Arr.flatMap(figures, (one) =>
    one.key === key ? [one.words("en"), one.words("fr")] : []
  );

it("takes its figures from the rules", () => {
  const [english, french] = saysOf("floor");
  expect(english).toContain("1,200 calories for a woman or 1,500 for a man");
  expect(french).toContain("1\u202F200 calories pour une femme");
  expect(saysOf("protein")[1]).toContain("1,6 g par kilo");
  expect(saysOf("losing")[0]).toContain("0.75 kg or less");
});

it("is named the same in the settings as everywhere else", () => {
  for (const language of LANGUAGES) {
    expect(t(language, "home.settings.entries.sources.label")).toBe(
      t(language, "details.sources.title")
    );
  }
});
