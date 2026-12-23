import AsyncStorage from "@react-native-async-storage/async-storage";

import { fakeFetch } from "@/api/fake-fetch";
import { writeSession } from "@/api/session";
import { rememberHealthConsent } from "@/privacy/consent";

import { lastSyncedAt, syncHealth } from "./auto-sync";
import { setHealthBridge } from "./bridge";
import type { DailyActivity, HealthBridge, WeightReading } from "./bridge";

const readActivity = jest.fn<Promise<DailyActivity[]>, [string]>(() =>
  Promise.resolve([{ activeKcal: 214, date: "2026-09-10", steps: 5400 }])
);

const readWeights = jest.fn<Promise<WeightReading[]>, [string]>(() =>
  Promise.resolve([])
);

/** A watch that has moved and a scale that was never used. */
const bridge: HealthBridge = {
  forgetAllMeals: () => Promise.resolve(),
  forgetMeal: () => Promise.resolve(),
  isAvailable: () => Promise.resolve(true),
  name: "apple-health",
  readActivity,
  readBody: () =>
    Promise.resolve({
      birthYear: null,
      heightCm: null,
      sex: null,
      weightKg: null,
    }),
  readWeights,
  requestPermissions: () => Promise.resolve(true),
  watchActivity: () => () => {
    // This watch never calls back, so there is nothing to stop.
  },
  writeMeal: () => Promise.resolve(),
  writeWeight: () => Promise.resolve(),
};

describe("syncHealth", () => {
  beforeEach(async () => {
    await AsyncStorage.removeMany([
      "gloups.health.lastSync",
      "gloups.health.weightsBackfilled",
    ]);
    await AsyncStorage.setItem("gloups.health.connected", "true");
    await rememberHealthConsent();
    await writeSession({ email: "", token: "token-1", userId: "user-1" });
    setHealthBridge(bridge);
    fakeFetch(() =>
      Promise.resolve(
        Response.json({ daysWritten: 1, weightsSkipped: 0, weightsWritten: 0 })
      )
    );
    readActivity.mockClear();
    readWeights.mockClear();
  });

  it("reads the watch and remembers when it did", async () => {
    expect(await syncHealth()).toMatchObject({ status: "synced" });
    expect(await lastSyncedAt()).not.toBeNull();
  });

  it("does not read again on every return to the foreground", async () => {
    await syncHealth();
    expect(await syncHealth()).toBeNull();
    expect(readActivity).toHaveBeenCalledTimes(1);
  });

  it("reads nothing before the person agrees to health data processing", async () => {
    await AsyncStorage.removeItem("gloups.consent.health");
    expect(await syncHealth({ force: true })).toBeNull();
    expect(readActivity).not.toHaveBeenCalled();
  });

  it("reads anyway when the person asks for it", async () => {
    await syncHealth();
    await syncHealth({ force: true });
    expect(readActivity).toHaveBeenCalledTimes(2);
  });

  it("reads nothing, and asks nothing, until the person connected Health", async () => {
    await AsyncStorage.removeMany(["gloups.health.connected"]);
    expect(await syncHealth()).toMatchObject({ status: "denied" });
    expect(readActivity).not.toHaveBeenCalled();
  });

  it("runs one read for callers arriving together", async () => {
    await Promise.all([
      syncHealth({ force: true }),
      syncHealth({ force: true }),
      syncHealth(),
    ]);
    expect(readActivity).toHaveBeenCalledTimes(1);
  });

  it("reads the past of the scale on the first sync only", async () => {
    await syncHealth();
    await syncHealth({ force: true });

    const [first, second] = readWeights.mock.calls.map(([since]) =>
      Date.parse(since)
    );

    expect(second - first).toBeGreaterThan(700 * 24 * 60 * 60 * 1000);
  });
});
