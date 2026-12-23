import type { Allergy, Appliance, CookingLevel, Diet } from "@gloups/contracts";

import { t } from "@/i18n";

/**
 * The words are read through getters, in the language of the moment: these
 * lists are built once, at import, and the language can change after.
 */
const appliance = (key: Appliance, path: string) => ({
  get detail(): string {
    return t(`planning.kitchen.appliances.${key}.detail`);
  },
  key,
  get label(): string {
    return t(`planning.kitchen.appliances.${key}.label`);
  },
  path,
});

/** In the order a French kitchen would list them, the everyday ones first. */
export const APPLIANCES = [
  appliance("oven", "M4 4h16v16H4zM4 9h16M8 6.5h.01M11 6.5h.01M8 13h8v4H8z"),
  appliance(
    "hob",
    "M3 5h18v14H3zM8.5 12a2.5 2.5 0 1 0 0-.01M15.5 12a2.5 2.5 0 1 0 0-.01"
  ),
  appliance(
    "microwave",
    "M3 6h18v12H3zM16 6v12M5.5 9.5h8v5h-8zM18.5 10h.01M18.5 13h.01"
  ),
  appliance(
    "airfryer",
    "M7 4h10a2 2 0 0 1 2 2v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a2 2 0 0 1 2-2zM5 12h14M10 8h4M10 16h4"
  ),
  appliance(
    "cookingRobot",
    "M8 9h8l-1 11H9zM6 9h12M10 4h4l1 5H9zM16 12h2.5a1.5 1.5 0 0 1 0 3H16"
  ),
  appliance(
    "multicooker",
    "M4 11h16v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM6 11a6 6 0 0 1 12 0M12 5V3.5M2.5 12H4M20 12h1.5"
  ),
  appliance(
    "steamer",
    "M5 10h14v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM4 10h16M5 15h14M9 3c-1 1.5 1 2.5 0 4M13 3c-1 1.5 1 2.5 0 4"
  ),
  appliance("blender", "M7 3h10l-2 11H9zM9 14h6l1 7H8zM12 17.5h.01M9.5 7h5"),
  appliance(
    "slowCooker",
    "M5 10h14v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM3 10h18M9 7h6M12 5v2"
  ),
];

// SAFETY: APPLIANCES lists every Appliance once, and each one gets a getter
// here, so every key of the record is defined.
export const APPLIANCE_LABEL = Object.defineProperties(
  {},
  Object.fromEntries(
    APPLIANCES.map((one) => [
      one.key,
      { enumerable: true, get: () => one.label },
    ])
  )
) as Record<Appliance, string>;

const level = (key: CookingLevel) => ({
  get detail(): string {
    return t(`planning.kitchen.cookingLevels.${key}.detail`);
  },
  key,
  get label(): string {
    return t(`planning.kitchen.cookingLevels.${key}.label`);
  },
});

/** How much cooking a recipe may ask for, as the person would say it. */
export const COOKING_LEVELS = [level("express"), level("easy"), level("keen")];

const diet = (key: Diet) => ({
  key,
  get label(): string {
    return t(`planning.kitchen.diets.${key}`);
  },
});

export const DIETS = [
  diet("omnivore"),
  diet("flexitarian"),
  diet("pescatarian"),
  diet("vegetarian"),
  diet("vegan"),
  diet("halal"),
];

const allergy = (key: Allergy) => ({
  key,
  get label(): string {
    return t(`planning.kitchen.allergies.${key}`);
  },
});

/** The most common first: gluten and lactose are what most people tick. */
export const ALLERGIES = [
  allergy("gluten"),
  allergy("lactose"),
  allergy("milk"),
  allergy("eggs"),
  allergy("peanuts"),
  allergy("nuts"),
  allergy("fish"),
  allergy("crustaceans"),
  allergy("molluscs"),
  allergy("soy"),
  allergy("sesame"),
  allergy("celery"),
  allergy("mustard"),
  allergy("sulphites"),
  allergy("lupin"),
];
