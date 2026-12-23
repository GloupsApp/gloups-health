import AsyncStorage from "@react-native-async-storage/async-storage";

import { clearLocalAccountData } from "./forget";

jest.mock("expo-router", () => ({ router: { replace: jest.fn() } }));
// Native sign-in exists only in a device build.
jest.mock("./native-sign-in", () => ({ forgetGoogleAccount: jest.fn() }));

describe("clearLocalAccountData", () => {
  it("removes what the account left, and keeps the catalogue and the language", async () => {
    await AsyncStorage.setMany({
      "gloups.catalog.country": "fr",
      "gloups.catalog.version": "2026-12-01T00:00:00.000Z",
      "gloups.consent.health": "2",
      "gloups.day": "{}",
      "gloups.language": "en",
      "gloups.weekChoices": "{}",
    });

    await clearLocalAccountData();

    expect(new Set(await AsyncStorage.getAllKeys())).toEqual(
      new Set([
        "gloups.catalog.country",
        "gloups.catalog.version",
        "gloups.language",
      ])
    );
  });
});
