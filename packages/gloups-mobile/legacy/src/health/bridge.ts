import { Platform } from "react-native";

export interface DailyActivity {
  date: string;
  activeKcal: number;
  steps: number;
}

export interface WeightReading {
  measuredAt: string;
  kg: number;
}

/** What Health knows of the body; each part null when it was never filled in there. */
export interface HealthBody {
  sex: "male" | "female" | null;
  birthYear: number | null;
  heightCm: number | null;
  weightKg: number | null;
}

export interface MealExport {
  /** The meal's own id, written as metadata so a rewrite replaces rather than adds. */
  id: string;
  eatenAt: string;
  title: string;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
}

/**
 * The device side of Apple Health and Health Connect. Garmin, Fitbit, Withings
 * and Oura all write into those two stores, so this one bridge covers them.
 */
export interface HealthBridge {
  readonly name: "apple-health" | "health-connect";
  isAvailable: () => Promise<boolean>;
  requestPermissions: () => Promise<boolean>;
  readActivity: (sinceIso: string) => Promise<DailyActivity[]>;
  readWeights: (sinceIso: string) => Promise<WeightReading[]>;
  readBody: () => Promise<HealthBody>;
  /** Calls back whenever new movement lands in the store; returns the unsubscribe. */
  watchActivity: (onChange: () => void) => () => void;
  writeMeal: (meal: MealExport) => Promise<void>;
  /** A weigh-in typed in Gloups, at the very instant the server keeps for it. */
  writeWeight: (reading: WeightReading) => Promise<void>;
  /** Removes whatever this meal wrote, when the meal itself is gone. */
  forgetMeal: (mealId: string) => Promise<void>;
  /** Removes every meal Gloups ever wrote, for an account being erased. */
  forgetAllMeals: () => Promise<void>;
}

let override: HealthBridge | null | undefined;

/** Lets the tests, and a future native module, swap the implementation in. */
export const setHealthBridge = (bridge: HealthBridge | null): void => {
  override = bridge;
};

export const getHealthBridge = (): HealthBridge | null => {
  if (override !== undefined) {
    return override;
  }

  if (Platform.OS !== "ios") {
    return null;
  }

  try {
    // Resolved lazily: the native module only exists in a device build, and the
    // tests run without one. The file is deliberately not named `.ios.ts`,
    // which would collide with Metro's platform resolution.
    // SAFETY: require is untyped; ./apple-health exports appleHealthBridge as a HealthBridge.
    return (require("./apple-health") as { appleHealthBridge: HealthBridge })
      .appleHealthBridge;
  } catch {
    return null;
  }
};
