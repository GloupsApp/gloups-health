import type { CookingSession } from "@gloups/domain/Kitchen/CookingSession";

const recipe = {
  carbG: 60,
  fatG: 12,
  fiberG: 14,
  finish: null,
  freezes: true,
  portions: 2,
  proteinG: 28,
  reheat: "3 min in the microwave",
  totalKcal: 560,
  why: "Smoky and slow",
} as const;

/** A chili for the lunches and a chicken for the dinner, cooked on a Monday for two. */
export const session: CookingSession = {
  boxes: [
    { date: "2026-12-22", mealType: "lunch", recipe: 0, storage: "fridge" },
    { date: "2026-12-22", mealType: "dinner", recipe: 1, storage: "fridge" },
    { date: "2026-12-25", mealType: "lunch", recipe: 0, storage: "freezer" },
  ],
  cookDate: "2026-12-21",
  id: "batch-1",
  inBox: false,
  minutes: 90,
  people: 2,
  recipes: [
    { ...recipe, appliances: ["hob"], mealType: "lunch", title: "Chili" },
    {
      ...recipe,
      appliances: ["oven"],
      finish: "Add the parsley",
      freezes: false,
      mealType: "dinner",
      portions: 1,
      title: "Roast chicken",
    },
  ],
  shopping: [
    { alternative: null, name: "Red beans", quantity: "2", recipes: [0] },
    { alternative: "turkey", name: "Chicken", quantity: "300 g", recipes: [1] },
    { alternative: null, name: "Onions", quantity: "3", recipes: [0, 1] },
  ],
  slots: [
    { date: "2026-12-22", mealType: "lunch" },
    { date: "2026-12-22", mealType: "dinner" },
    { date: "2026-12-25", mealType: "lunch" },
    { date: "2026-12-25", mealType: "dinner" },
  ],
  steps: [
    {
      appliance: "oven",
      minutes: 40,
      passive: true,
      recipe: 1,
      text: "Roast the chicken",
    },
    {
      appliance: "hob",
      minutes: 10,
      passive: false,
      recipe: 0,
      text: "Brown the onions",
    },
    {
      appliance: null,
      minutes: 10,
      passive: false,
      recipe: null,
      text: "Fill the boxes",
    },
  ],
  writtenBy: "batch-1",
};
