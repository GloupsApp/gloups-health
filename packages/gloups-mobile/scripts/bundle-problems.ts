import * as Str from "effect/String";

interface Bundle {
  readonly bytes: number;
  readonly map: string;
}

/** Minified JavaScript, in bytes. */
export const SIZE_BUDGET = 1_200_000;

// A map lists the files Metro bundled and holds the pre-bundle, whose comments
// name the files Vite put in it, so one search covers both.
const hasReact = ({ map }: Bundle): boolean =>
  Str.includes("node_modules/react/")(map);

/** What is wrong with `app`, given a `control` that does import React. */
export const problems = (check: {
  readonly app: Bundle;
  readonly control: Bundle;
  readonly release: boolean;
}): readonly string[] => [
  ...(hasReact(check.app) ? ["React is in the bundle"] : []),
  ...(hasReact(check.control)
    ? []
    : ["the control bundle holds no React, so this check proves nothing"]),
  ...(check.release && check.app.bytes > SIZE_BUDGET
    ? [`${check.app.bytes} bytes, over the budget of ${SIZE_BUDGET}`]
    : []),
];
