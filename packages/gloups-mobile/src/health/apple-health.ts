import {
  BiologicalSex,
  ComparisonPredicateOperator,
  deleteObjects,
  getBiologicalSexAsync,
  getDateOfBirthAsync,
  getMostRecentQuantitySample,
  isHealthDataAvailable,
  subscribeToChanges,
  queryQuantitySamples,
  queryStatisticsCollectionForQuantity,
  requestAuthorization,
  saveQuantitySample,
} from "@kingstinct/react-native-healthkit";

import { todayKey } from "@/store/day";

import type {
  DailyActivity,
  HealthBody,
  HealthBridge,
  MealExport,
  WeightReading,
} from "./bridge";

const READ = [
  "HKQuantityTypeIdentifierActiveEnergyBurned",
  "HKQuantityTypeIdentifierBodyMass",
  "HKQuantityTypeIdentifierStepCount",
  "HKQuantityTypeIdentifierHeight",
  "HKCharacteristicTypeIdentifierBiologicalSex",
  "HKCharacteristicTypeIdentifierDateOfBirth",
] as const;

const WRITE = [
  "HKQuantityTypeIdentifierDietaryEnergyConsumed",
  "HKQuantityTypeIdentifierDietaryProtein",
  "HKQuantityTypeIdentifierDietaryCarbohydrates",
  "HKQuantityTypeIdentifierDietaryFatTotal",
] as const;

function isoDay(value: Date | string): string {
  return new Date(value).toISOString().slice(0, 10);
}

/**
 * Each local day's total as the Health app shows it. HealthKit keeps every source's samples side
 * by side and settles overlaps by the user's source order; summing raw samples cannot.
 */
async function sumByDay(
  identifier:
    | "HKQuantityTypeIdentifierActiveEnergyBurned"
    | "HKQuantityTypeIdentifierStepCount",
  unit: "kcal" | "count",
  sinceIso: string
): Promise<Map<string, number>> {
  // From local midnight, so the first day is counted whole rather than from the hour of the sync.
  const midnight = new Date(sinceIso);
  midnight.setHours(0, 0, 0, 0);

  const days = await queryStatisticsCollectionForQuantity(
    identifier,
    ["cumulativeSum"],
    midnight,
    { day: 1 },
    {
      filter: { date: { endDate: new Date(), startDate: midnight } },
      unit,
    }
  );

  const totals = new Map<string, number>();

  for (const day of days) {
    if (day.startDate !== undefined && day.sumQuantity !== undefined) {
      totals.set(todayKey(new Date(day.startDate)), day.sumQuantity.quantity);
    }
  }

  return totals;
}

/** The metadata key each sample carries, so a meal can find its own samples again. */
const MEAL_KEY = "app.gloups.health.meal";

async function forgetMeal(mealId: string): Promise<void> {
  for (const identifier of WRITE) {
    await deleteObjects(identifier, {
      metadata: {
        operatorType: ComparisonPredicateOperator.equalTo,
        value: mealId,
        withMetadataKey: MEAL_KEY,
      },
    });
  }
}

export const appleHealthBridge: HealthBridge = {
  forgetAllMeals: async () => {
    // A key with no value matches every sample that carries it, whatever the meal.
    for (const identifier of WRITE) {
      await deleteObjects(identifier, {
        metadata: { withMetadataKey: MEAL_KEY },
      });
    }
  },

  forgetMeal,

  isAvailable: async () => {
    try {
      return await isHealthDataAvailable();
    } catch {
      return false;
    }
  },

  name: "apple-health",

  readActivity: async (sinceIso: string): Promise<DailyActivity[]> => {
    const [energy, steps] = await Promise.all([
      sumByDay("HKQuantityTypeIdentifierActiveEnergyBurned", "kcal", sinceIso),
      sumByDay("HKQuantityTypeIdentifierStepCount", "count", sinceIso),
    ]);

    const days = new Set([...energy.keys(), ...steps.keys()]);
    return [...days]
      .sort()
      .map((date) => ({
        date,
        activeKcal: Math.round(energy.get(date) ?? 0),
        steps: Math.round(steps.get(date) ?? 0),
      }))
      .filter((day) => day.activeKcal > 0 || day.steps > 0);
  },

  readBody: async (): Promise<HealthBody> => {
    // Each part on its own: a refused or empty one must not hide the others.
    const [sex, birth, height, weight] = await Promise.all([
      getBiologicalSexAsync().catch(() => BiologicalSex.notSet),
      getDateOfBirthAsync().catch(() => undefined),
      getMostRecentQuantitySample("HKQuantityTypeIdentifierHeight", "cm").catch(
        () => undefined
      ),
      getMostRecentQuantitySample(
        "HKQuantityTypeIdentifierBodyMass",
        "kg"
      ).catch(() => undefined),
    ]);

    return {
      sex:
        sex === BiologicalSex.male
          ? "male"
          : sex === BiologicalSex.female
            ? "female"
            : null,
      birthYear: birth === undefined ? null : new Date(birth).getFullYear(),
      heightCm: height === undefined ? null : Math.round(height.quantity),
      weightKg:
        weight === undefined ? null : Math.round(weight.quantity * 10) / 10,
    };
  },

  readWeights: async (sinceIso: string): Promise<WeightReading[]> => {
    const samples = (await queryQuantitySamples(
      "HKQuantityTypeIdentifierBodyMass",
      {
        filter: {
          date: { startDate: new Date(sinceIso), endDate: new Date() },
        },
        limit: -1,
        unit: "kg",
      }
    )) as readonly { quantity: number; startDate: Date | string }[];

    // One reading per day, the last one, so a curious morning does not count twice.
    const byDay = new Map<string, WeightReading>();
    for (const sample of samples) {
      byDay.set(isoDay(sample.startDate), {
        measuredAt: new Date(sample.startDate).toISOString(),
        kg: Math.round(sample.quantity * 10) / 10,
      });
    }
    return [...byDay.values()].sort((a, b) =>
      a.measuredAt.localeCompare(b.measuredAt)
    );
  },

  requestPermissions: async () => {
    try {
      // iOS never reveals whether read access was granted, so a true here only
      // means the sheet was answered, not that data will come back.
      return await requestAuthorization({
        toRead: [...READ],
        toShare: [...WRITE, "HKQuantityTypeIdentifierBodyMass"],
      });
    } catch {
      return false;
    }
  },

  watchActivity: (onChange: () => void) => {
    const subscription = subscribeToChanges(
      "HKQuantityTypeIdentifierActiveEnergyBurned",
      () => onChange()
    );
    return () => {
      subscription.remove();
    };
  },

  writeMeal: async (meal: MealExport) => {
    // Whatever this meal wrote before goes first: a meal confirmed twice, or
    // corrected after, must replace its samples rather than pile on them.
    await forgetMeal(meal.id);

    const at = new Date(meal.eatenAt);
    const entries: [(typeof WRITE)[number], "kcal" | "g", number][] = [
      ["HKQuantityTypeIdentifierDietaryEnergyConsumed", "kcal", meal.kcal],
      ["HKQuantityTypeIdentifierDietaryProtein", "g", meal.proteinG],
      ["HKQuantityTypeIdentifierDietaryCarbohydrates", "g", meal.carbG],
      ["HKQuantityTypeIdentifierDietaryFatTotal", "g", meal.fatG],
    ];

    for (const [identifier, unit, value] of entries) {
      // The library types allow no custom key on dietary samples; HealthKit does,
      // and the key is what lets the meal find its samples again.
      if (value > 0) {
        await saveQuantitySample(identifier, unit, value, at, at, {
          [MEAL_KEY]: meal.id,
        } as never);
      }
    }
  },

  writeWeight: async (reading: WeightReading) => {
    const at = new Date(reading.measuredAt);
    await saveQuantitySample(
      "HKQuantityTypeIdentifierBodyMass",
      "kg",
      reading.kg,
      at,
      at
    );
  },
};
