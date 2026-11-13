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

export const readPreferences = async (): Promise<HealthPreferences> => {
  try {
    const raw = await AsyncStorage.getItem(KEY);

    if (raw === null) {
      return DEFAULT_PREFERENCES;
    }

    // Merge rather than replace, so a preference added later has a sane value.
    // SAFETY: only writePreferences writes this key, always with a whole
    // HealthPreferences; unparsable text falls to the catch below.
    return {
      ...DEFAULT_PREFERENCES,
      ...(JSON.parse(raw) as Partial<HealthPreferences>),
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
};

export const writePreferences = async (
  preferences: HealthPreferences
): Promise<void> => {
  await AsyncStorage.setItem(KEY, JSON.stringify(preferences));
};
