import AsyncStorage from "@react-native-async-storage/async-storage";

export interface HealthPreferences {
  activity: boolean;
  weight: boolean;
  steps: boolean;
  writeMeals: boolean;
  writeWeights: boolean;
}

const KEY = "gloups.healthPreferences";

export const DEFAULT_PREFERENCES: HealthPreferences = {
  activity: true,
  steps: true,
  weight: true,
  writeMeals: true,
  writeWeights: true,
};

export async function readPreferences(): Promise<HealthPreferences> {
  try {
    const raw = await AsyncStorage.getItem(KEY);

    if (raw === null) {
      return DEFAULT_PREFERENCES;
    }
    // Merge rather than replace, so a preference added later has a sane value.
    return {
      ...DEFAULT_PREFERENCES,
      ...(JSON.parse(raw) as Partial<HealthPreferences>),
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export async function writePreferences(
  preferences: HealthPreferences
): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(preferences));
}
