import { expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";

import { MACROS } from "../../src/format/macros.ts";

it("names each macro in the language it is asked for", () => {
  expect(
    Arr.map(MACROS, ({ key, label, short }) => [
      key,
      label("en"),
      label("fr"),
      short("en"),
      short("fr"),
    ])
  ).toStrictEqual([
    ["protein", "Protein", "Protéines", "Prot.", "Prot."],
    ["carb", "Carbs", "Glucides", "Carbs", "Gluc."],
    ["fat", "Fat", "Lipides", "Fat", "Lip."],
    ["fiber", "Fiber", "Fibres", "Fiber", "Fibres"],
  ]);
});
