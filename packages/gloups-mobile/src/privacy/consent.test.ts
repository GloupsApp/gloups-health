import AsyncStorage from "@react-native-async-storage/async-storage";

import { apiFetch } from "@/api/client";

import {
  CONSENT_VERSION,
  hasHealthConsent,
  recordHealthConsent,
} from "./consent";

jest.mock("@/api/client", () => ({ apiFetch: jest.fn(async () => ({})) }));

describe("health consent", () => {
  beforeEach(async () => {
    await AsyncStorage.removeMany(["gloups.consent.health"]);
    (apiFetch as jest.Mock).mockClear();
  });

  it("starts without consent", async () => {
    expect(await hasHealthConsent()).toBe(false);
  });

  it("sends consent to the server and remembers it", async () => {
    await recordHealthConsent();
    expect(apiFetch).toHaveBeenCalledWith("/me/health-consent", {
      body: JSON.stringify({ version: CONSENT_VERSION }),
      method: "PUT",
    });
    expect(await hasHealthConsent()).toBe(true);
  });

  it("remembers nothing when the server refuses", async () => {
    (apiFetch as jest.Mock).mockRejectedValueOnce(new Error("network_error"));
    await expect(recordHealthConsent()).rejects.toThrow("network_error");
    expect(await hasHealthConsent()).toBe(false);
  });

  it("asks again after an older version", async () => {
    await AsyncStorage.setItem(
      "gloups.consent.health",
      String(CONSENT_VERSION - 1)
    );
    expect(await hasHealthConsent()).toBe(false);
  });
});
