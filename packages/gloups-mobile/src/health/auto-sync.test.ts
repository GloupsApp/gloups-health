import AsyncStorage from "@react-native-async-storage/async-storage";

import { rememberHealthConsent } from "@/privacy/consent";

import { lastSyncedAt, syncHealth } from "./auto-sync";

jest.mock("@/api/client", () => ({
  apiFetch: jest.fn(async () => ({
    daysWritten: 1,
    weightsSkipped: 0,
    weightsWritten: 0,
  })),
}));

// jest only lets a mock factory reach names prefixed with "mock".
const mockReadActivity = jest.fn(async () => [
  { activeKcal: 214, date: "2026-09-10", steps: 5400 },
]);

const mockReadWeights = jest.fn(
  async (_since: string): Promise<{ measuredAt: string; kg: number }[]> => []
);

jest.mock("./bridge", () => ({
  getHealthBridge: () => ({
    forgetMeal: async () => undefined,
    isAvailable: async () => true,
    readActivity: mockReadActivity,
    readWeights: mockReadWeights,
    requestPermissions: async () => true,
    writeMeal: async () => true,
    writeWeight: async () => undefined,
  }),
}));

describe("syncHealth", () => {
  beforeEach(async () => {
    await AsyncStorage.removeMany([
      "gloups.health.lastSync",
      "gloups.health.weightsBackfilled",
    ]);
    await AsyncStorage.setItem("gloups.health.connected", "true");
    await rememberHealthConsent();
    mockReadActivity.mockClear();
    mockReadWeights.mockClear();
  });

  it("reads the watch and remembers when it did", async () => {
    expect(await syncHealth()).toMatchObject({ status: "synced" });
    expect(await lastSyncedAt()).not.toBeNull();
  });

  it("does not read again on every return to the foreground", async () => {
    await syncHealth();
    expect(await syncHealth()).toBeNull();
    expect(mockReadActivity).toHaveBeenCalledTimes(1);
  });

  it("reads nothing before the person agrees to health data processing", async () => {
    await AsyncStorage.removeItem("gloups.consent.health");
    expect(await syncHealth({ force: true })).toBeNull();
    expect(mockReadActivity).not.toHaveBeenCalled();
  });

  it("reads anyway when the person asks for it", async () => {
    await syncHealth();
    await syncHealth({ force: true });
    expect(mockReadActivity).toHaveBeenCalledTimes(2);
  });

  it("reads nothing, and asks nothing, until the person connected Health", async () => {
    await AsyncStorage.removeMany(["gloups.health.connected"]);
    expect(await syncHealth()).toMatchObject({ status: "denied" });
    expect(mockReadActivity).not.toHaveBeenCalled();
  });

  it("runs one read for callers arriving together", async () => {
    await Promise.all([
      syncHealth({ force: true }),
      syncHealth({ force: true }),
      syncHealth(),
    ]);
    expect(mockReadActivity).toHaveBeenCalledTimes(1);
  });

  it("reads the past of the scale on the first sync only", async () => {
    await syncHealth();
    await syncHealth({ force: true });

    const [first, second] = mockReadWeights.mock.calls.map(([since]) =>
      Date.parse(since)
    );

    expect(second - first).toBeGreaterThan(700 * 24 * 60 * 60 * 1000);
  });
});
