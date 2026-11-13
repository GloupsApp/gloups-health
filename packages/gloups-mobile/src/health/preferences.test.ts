import {
  DEFAULT_PREFERENCES,
  readPreferences,
  writePreferences,
} from "./preferences";

describe("health preferences", () => {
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
    const AsyncStorage = jest.requireMock(
      "@react-native-async-storage/async-storage"
    );

    await AsyncStorage.setItem(
      "gloups.healthPreferences",
      JSON.stringify({ weight: false })
    );

    await expect(readPreferences()).resolves.toEqual({
      ...DEFAULT_PREFERENCES,
      weight: false,
    });
  });
});
