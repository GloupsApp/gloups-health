import { expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";

import { MACROS } from "../../src/format/macros.ts";

it("names each macro in the language it is asked for", () => {
  expect(
    Arr.map(MACROS, ({ key, label, short }) => [
      key,
      label("en"),
      label("fr"),
      short("fr"),
    ])
  ).toStrictEqual([
    ["protein", "Protein", "Protéines", "Prot"],
    ["carb", "Carbs", "Glucides", "Gluc"],
    ["fat", "Fat", "Lipides", "Lip"],
    ["fiber", "Fiber", "Fibres", "Fibres"],
  ]);
});
