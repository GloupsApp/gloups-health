import AsyncStorage from "@react-native-async-storage/async-storage";

import {
  CONSENT_VERSION,
  hasHealthConsent,
  recordHealthConsent,
} from "./consent";
import type { SendConsent } from "./consent";

const refuse: SendConsent = () => Promise.reject(new Error("network_error"));

describe("health consent", () => {
  beforeEach(async () => {
    await AsyncStorage.removeMany(["gloups.consent.health"]);
  });

  it("starts without consent", async () => {
    expect(await hasHealthConsent()).toBe(false);
  });

  it("sends consent to the server and remembers it", async () => {
    const send = jest.fn<ReturnType<SendConsent>, Parameters<SendConsent>>(() =>
      Promise.resolve()
    );

    await recordHealthConsent(send);
    expect(send).toHaveBeenCalledWith("/me/health-consent", {
      body: JSON.stringify({ version: CONSENT_VERSION }),
      method: "PUT",
    });
    expect(await hasHealthConsent()).toBe(true);
  });

  it("remembers nothing when the server refuses", async () => {
    await expect(recordHealthConsent(refuse)).rejects.toThrow("network_error");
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
