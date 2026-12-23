import { expect, it } from "@effect/vitest";
import {
  Allergy,
  Appliance,
  CookingLevel,
  Diet,
} from "@gloups/domain/rules/kitchen";
import * as Arr from "effect/Array";
import * as Order from "effect/Order";

import {
  ALLERGIES,
  applianceLabel,
  APPLIANCES,
  COOKING_LEVELS,
  DIETS,
} from "../../src/format/kitchen.ts";

// The settings could not show, nor untick, a choice that is missing here.
it.each([
  ["appliance", APPLIANCES, Appliance.literals],
  ["cooking level", COOKING_LEVELS, CookingLevel.literals],
  ["diet", DIETS, Diet.literals],
  ["allergy", ALLERGIES, Allergy.literals],
])("offers every %s a kitchen can have, once", (_, offered, known) => {
  const keys = Arr.map(offered, (choice): string => choice.key);

  expect(Arr.sort(keys, Order.String)).toStrictEqual(
    Arr.sort(known, Order.String)
  );
});

it("says a choice in the language it is asked for", () => {
  const said = Arr.map(["en", "fr"] as const, (language) => [
    applianceLabel("slowCooker", language),
    COOKING_LEVELS[0]?.label(language),
    DIETS[0]?.label(language),
    ALLERGIES[2]?.label(language),
  ]);

  expect(said).toStrictEqual([
    ["Slow cooker", "Quick", "Everything", "Milk"],
    ["Mijoteuse", "Vite fait", "De tout", "Lait"],
  ]);
});

it("has nothing to add about an appliance everyone knows", () => {
  const [oven] = APPLIANCES;

  expect([oven?.key, oven?.label("fr"), oven?.detail("fr")]).toStrictEqual([
    "oven",
    "Four",
    "",
  ]);
});
