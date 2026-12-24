import * as Arr from "effect/Array";
import * as Record from "effect/Record";
import * as Str from "effect/String";

interface Bundle {
  readonly bytes: number;
  readonly map: string;
}

/** Minified JavaScript, in bytes. */
export const SIZE_BUDGET = 1_200_000;

// A map lists the files Metro bundled and holds the pre-bundle, whose comments
// name the files Vite put in it, so one search covers both.
const has =
  (folder: string) =>
  ({ map }: Bundle): boolean =>
    Str.includes(`node_modules/${folder}/`)(map);

/** What native replaces, by its folder in `node_modules`. */
const UNWANTED = { React: "react", "Sentry's JavaScript": "@sentry" };

/** What is wrong with `app`, given a `control` that imports what it must not. */
export const problems = (check: {
  readonly app: Bundle;
  readonly control: Bundle;
  readonly release: boolean;
}): readonly string[] => [
  ...Arr.flatMap(Record.toEntries(UNWANTED), ([name, folder]) => [
    ...(has(folder)(check.app) ? [`${name} is in the bundle`] : []),
    ...(has(folder)(check.control)
      ? []
      : [`${name} is not in the control bundle, so this check proves nothing`]),
  ]),
  ...(check.release && check.app.bytes > SIZE_BUDGET
    ? [`${check.app.bytes} bytes, over the budget of ${SIZE_BUDGET}`]
    : []),
];
