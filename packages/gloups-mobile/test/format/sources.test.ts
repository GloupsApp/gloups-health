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

it.each(LANGUAGES)(
  "gives every address once, over https, in %s",
  (language) => {
    const pages = Arr.map(ids, (id) => pageOf({ id, language }));
    const urls = Arr.map(pages, ({ url }) => url);

    expect(Arr.filter(urls, (url) => !Str.startsWith("https://")(url))).toEqual(
      []
    );
    expect(new Set(urls).size).toBe(urls.length);
    expect(new Set(Arr.map(pages, ({ name }) => name)).size).toBe(pages.length);
  }
);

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

it("warns an English reader of a page in French", () => {
  const { name, url } = pageOf({ id: "ansesThawing", language: "en" });
  const french = pageOf({ id: "ansesThawing", language: "fr" });

  expect(name).toBe("Anses, keeping food well (in French)");
  expect(french).toStrictEqual({
    name: "Anses, bien conserver ses aliments",
    url,
  });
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
  expect(saysOf("cooling")[0]).toContain("eat it within 2 days");
  expect(saysOf("losing")[0]).toContain("0.75 kg or less");
  expect(saysOf("gaining")[0]).toContain("0.5% of your weight a week");
  expect(saysOf("protein")[0]).toContain("body mass index of 25");
  expect(saysOf("energyMarks")[0]).toContain(
    "100 and 400 per 100 g, or 50 and 200 for a drink"
  );
});

it("tells the usual day of a watch from the guess made without one", () => {
  expect(saysOf("ordinaryDay")[0]).toMatch(/^Without a week of watch data/u);
  expect(saysOf("ordinaryDay")[0]).toContain("from 1.2 to 1.9");
  expect(saysOf("watch")[0]).toContain("your last 14 days");
});

it("does not take the advice on the week for an AI's", () => {
  expect(saysOf("weekAdvice")[0]).toContain("Fixed rules pick it, not an AI");
});

it("is named the same in the settings as everywhere else", () => {
  for (const language of LANGUAGES) {
    expect(t(language, "home.settings.entries.sources.label")).toBe(
      t(language, "details.sources.title")
    );
  }
});
