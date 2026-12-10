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
import type { AnyMap } from "react-native-nitro-modules";

import { inTurn } from "@/lib/in-turn";
import { sorted } from "@/lib/sorted";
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

/**
 * Each local day's total as the Health app shows it. HealthKit keeps every source's samples side
 * by side and settles overlaps by the user's source order; summing raw samples cannot.
 */
const sumByDay = async (
  identifier:
    | "HKQuantityTypeIdentifierActiveEnergyBurned"
    | "HKQuantityTypeIdentifierStepCount",
  unit: "kcal" | "count",
  sinceIso: string
): Promise<Map<string, number>> => {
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
};

/** The metadata key each sample carries, so a meal can find its own samples again. */
const MEAL_KEY = "app.gloups.health.meal";

const forgetMeal = async (mealId: string): Promise<void> => {
  await inTurn(WRITE, async (identifier) => {
    await deleteObjects(identifier, {
      metadata: {
        operatorType: ComparisonPredicateOperator.equalTo,
        value: mealId,
        withMetadataKey: MEAL_KEY,
      },
    });
  });
};

/** A part Health never filled in, or refused to give, reads as null. */
const orNull = <T>(read: Promise<T | undefined>): Promise<T | null> =>
  read.then(
    (value) => value ?? null,
    () => null
  );

const sexOf = (sex: BiologicalSex): HealthBody["sex"] => {
  if (sex === BiologicalSex.male) {
    return "male";
  }

  if (sex === BiologicalSex.female) {
    return "female";
  }

  return null;
};

export const appleHealthBridge: HealthBridge = {
  forgetAllMeals: async () => {
    // A key with no value matches every sample that carries it, whatever the meal.
    await inTurn(WRITE, async (identifier) => {
      await deleteObjects(identifier, {
        metadata: { withMetadataKey: MEAL_KEY },
      });
    });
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

    return sorted(days).flatMap((date) => {
      const day = {
        activeKcal: Math.round(energy.get(date) ?? 0),
        date,
        steps: Math.round(steps.get(date) ?? 0),
      };

      return day.activeKcal > 0 || day.steps > 0 ? [day] : [];
    });
  },

  readBody: async (): Promise<HealthBody> => {
    // Each part on its own: a refused or empty one must not hide the others.
    const [sex, birth, height, weight] = await Promise.all([
      getBiologicalSexAsync().catch(() => BiologicalSex.notSet),
      orNull(getDateOfBirthAsync()),
      orNull(
        getMostRecentQuantitySample("HKQuantityTypeIdentifierHeight", "cm")
      ),
      orNull(
        getMostRecentQuantitySample("HKQuantityTypeIdentifierBodyMass", "kg")
      ),
    ]);

    return {
      birthYear: birth === null ? null : new Date(birth).getFullYear(),
      heightCm: height === null ? null : Math.round(height.quantity),
      sex: sexOf(sex),
      weightKg: weight === null ? null : Math.round(weight.quantity * 10) / 10,
    };
  },

  readWeights: async (sinceIso: string): Promise<WeightReading[]> => {
    const samples = await queryQuantitySamples(
      "HKQuantityTypeIdentifierBodyMass",
      {
        // Oldest first, so the last one written for a day is its latest.
        ascending: true,
        filter: {
          date: { endDate: new Date(), startDate: new Date(sinceIso) },
        },
        limit: -1,
        unit: "kg",
      }
    );

    // One reading per local day, the last one, so a curious morning does not count twice.
    const byDay = new Map<string, WeightReading>();

    for (const sample of samples) {
      byDay.set(todayKey(new Date(sample.startDate)), {
        kg: Math.round(sample.quantity * 10) / 10,
        measuredAt: new Date(sample.startDate).toISOString(),
      });
    }

    return sorted(byDay.values(), (a, b) =>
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

    // The library types allow no custom key on dietary samples; HealthKit does,
    // and the key is what lets the meal find its samples again.
    const metadata: AnyMap = { [MEAL_KEY]: meal.id };

    await inTurn(
      entries.filter((entry) => entry[2] > 0),
      async ([identifier, unit, value]) => {
        await saveQuantitySample(identifier, unit, value, at, at, metadata);
      }
    );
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
