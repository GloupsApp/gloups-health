import AsyncStorage from "@react-native-async-storage/async-storage";

import {
  DEFAULT_PREFERENCES,
  readPreferences,
  writePreferences,
} from "./preferences";

const KEY = "gloups.healthPreferences";

describe("health preferences", () => {
  // Through the same AsyncStorage the module reads, emptied before each test.
  beforeEach(() => AsyncStorage.removeItem(KEY));

  it("starts with everything on", async () => {
    await expect(readPreferences()).resolves.toEqual(DEFAULT_PREFERENCES);
  });

  it("reads back what it wrote", async () => {
    await writePreferences({ ...DEFAULT_PREFERENCES, weight: false });
    await expect(readPreferences()).resolves.toEqual({
      ...DEFAULT_PREFERENCES,
      weight: false,
    });
  });

  it("fills in a preference that was not stored yet", async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify({ weight: false }));

    await expect(readPreferences()).resolves.toEqual({
      ...DEFAULT_PREFERENCES,
      weight: false,
    });
  });
});
