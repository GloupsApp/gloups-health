import * as Arr from "effect/Array";
import * as Predicate from "effect/Predicate";
import * as Str from "effect/String";
import { Locator } from "effect/ui/testing";

/** Any space stands for the no-break ones the app writes. */
const pattern = (words: string) =>
  RegExp(
    `^\\s*${Str.replaceAll(
      Str.replaceAll(words, /[$()*+.?[\\\]^{|}]/gu, "\\$&"),
      " ",
      "\\s"
    )}$`,
    "u"
  );

/** What is written so, whatever its spaces. */
export const written = (words: string | RegExp): Locator.Locator =>
  Locator.text(Predicate.isString(words) ? pattern(words) : words);

/** What a screen reader calls so, whatever its spaces. */
export const called = (words: string | RegExp): Locator.Locator =>
  Locator.make(`called ${words}`, (root) => {
    const label = Predicate.isString(words) ? pattern(words) : words;

    return Arr.filter(Locator.elements(root), ({ props }) => {
      const said = props?.["accessibilityLabel"];

      return typeof said === "string" && label.test(said);
    });
  });

/** The first of them: the bar repeats what the title holds. */
export const firstOf = (locator: Locator.Locator): Locator.Locator =>
  Locator.make("the first of them", (root) =>
    Arr.take(Locator.all(root, locator), 1)
  );
