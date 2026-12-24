import * as Arr from "effect/Array";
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
export const written = (words: string): Locator.Locator =>
  Locator.text(pattern(words));

/** What a screen reader calls so, whatever its spaces. */
export const called = (words: string): Locator.Locator =>
  Locator.make(`called ${words}`, (root) => {
    const label = pattern(words);

    return Arr.filter(Locator.elements(root), ({ props }) => {
      const said = props?.["accessibilityLabel"];

      return typeof said === "string" && label.test(said);
    });
  });
