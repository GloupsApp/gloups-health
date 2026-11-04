type Portion = Readonly<{ amount: number; unit: "serving" | "g" | "ml" }>;

export interface NutrientValues {
  readonly carbohydrateGrams: number | null;
  readonly energyKcal: number | null;
  readonly fatGrams: number | null;
  readonly proteinGrams: number | null;
}

export type MealNutrition = Readonly<{ values: NutrientValues }> &
  (
    | Readonly<{ basis: "whole_meal"; portion: Portion | null }>
    | Readonly<{ basis: "per_portion"; labelAmount: number; portion: Portion }>
  );

type NutrientTotal =
  | Readonly<{ state: "missing"; value: null }>
  | Readonly<{ state: "partial" | "complete"; value: number }>;

type Contributions = readonly Readonly<{
  mealId: string;
  values: NutrientValues;
}>[];

export interface MealNutritionSummary {
  readonly contributions: Contributions;
  readonly totals: Readonly<Record<keyof NutrientValues, NutrientTotal>>;
}

const unknownValues: NutrientValues = {
  carbohydrateGrams: null,
  energyKcal: null,
  fatGrams: null,
  proteinGrams: null,
};

const scale = (value: number | null, ratio: number) =>
  value === null ? null : value * ratio;

const quantities = (nutrition: MealNutrition | undefined): NutrientValues => {
  if (nutrition === undefined) {
    return unknownValues;
  }

  if (nutrition.basis === "whole_meal") {
    return nutrition.values;
  }

  const ratio = nutrition.portion.amount / nutrition.labelAmount;

  const { carbohydrateGrams, energyKcal, fatGrams, proteinGrams } =
    nutrition.values;

  return {
    carbohydrateGrams: scale(carbohydrateGrams, ratio),
    energyKcal: scale(energyKcal, ratio),
    fatGrams: scale(fatGrams, ratio),
    proteinGrams: scale(proteinGrams, ratio),
  };
};

const total = (
  contributions: Contributions,
  nutrient: keyof NutrientValues
): NutrientTotal => {
  let value = 0;
  let known = 0;

  for (const { values } of contributions) {
    const quantity = values[nutrient];

    if (quantity !== null) {
      value += quantity;
      known += 1;
    }
  }

  if (known === 0) {
    return { state: "missing", value: null };
  }

  return {
    state: known === contributions.length ? "complete" : "partial",
    value,
  };
};

export const summarizeNutrition = (
  meals: readonly Readonly<{ id: string; nutrition?: MealNutrition }>[]
): MealNutritionSummary => {
  const contributions = meals.map(({ id, nutrition }) => ({
    mealId: id,
    values: quantities(nutrition),
  }));

  return {
    contributions,
    totals: {
      carbohydrateGrams: total(contributions, "carbohydrateGrams"),
      energyKcal: total(contributions, "energyKcal"),
      fatGrams: total(contributions, "fatGrams"),
      proteinGrams: total(contributions, "proteinGrams"),
    },
  };
};
