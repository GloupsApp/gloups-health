import AsyncStorage from "@react-native-async-storage/async-storage";

import type { HealthBridge, MealExport, WeightReading } from "./bridge";
import {
  connectHealth,
  forgetMealInHealth,
  healthConnected,
  pullFromHealth,
  pushMealToHealth,
  pushWeightToHealth,
} from "./sync";
import type { HealthApi } from "./sync";

/**
 * A write that takes a moment, as HealthKit's do; resolves with the time it
 * waited. Tests run on Node, which has withResolvers.
 */
const sleep = (ms: number): Promise<number> => {
  const { promise, resolve } = Promise.withResolvers<number>();

  setTimeout(() => resolve(ms), ms);

  return promise;
};

const activity = [{ activeKcal: 420, date: "2026-09-12", steps: 11_200 }];
const weights = [{ kg: 74.2, measuredAt: "2026-09-12T07:00:00.000Z" }];

const bridgeStub = (overrides: Partial<HealthBridge> = {}): HealthBridge => ({
  forgetAllMeals: () => Promise.resolve(),
  forgetMeal: () => Promise.resolve(),
  isAvailable: () => Promise.resolve(true),
  name: "apple-health",
  readActivity: () => Promise.resolve(activity),
  readBody: () =>
    Promise.resolve({
      birthYear: null,
      heightCm: null,
      sex: null,
      weightKg: null,
    }),
  readWeights: () => Promise.resolve(weights),
  requestPermissions: () => Promise.resolve(true),
  watchActivity: () => () => {
    // This store never calls back, so there is nothing to stop.
  },
  writeMeal: () => Promise.resolve(),
  writeWeight: () => Promise.resolve(),
  ...overrides,
});

type SyncPayload = Parameters<HealthApi["sync"]>[0];

const apiStub = (): HealthApi & { payloads: SyncPayload[] } => {
  const payloads: SyncPayload[] = [];

  return {
    payloads,
    sync: (payload) => {
      payloads.push(payload);

      return Promise.resolve({
        daysWritten: 1,
        weightsSkipped: 0,
        weightsWritten: 1,
      });
    },
  };
};

describe("pullFromHealth", () => {
  it("pushes what it reads and reports what landed", async () => {
    const api = apiStub();
    const outcome = await pullFromHealth(bridgeStub(), api);

    expect(outcome).toEqual({
      daysWritten: 1,
      status: "synced",
      weightsWritten: 1,
    });
    expect(api.payloads[0]).toEqual({ activity, weights });
  });

  it("says so when there is no bridge at all", async () => {
    const api = apiStub();
    expect(await pullFromHealth(null, api)).toEqual({
      daysWritten: 0,
      status: "unavailable",
      weightsWritten: 0,
    });
    expect(api.payloads).toHaveLength(0);
  });

  it("never raises the permission sheet itself", async () => {
    const requestPermissions = jest.fn(() => Promise.resolve(true));
    await pullFromHealth(bridgeStub({ requestPermissions }), apiStub());

    expect(requestPermissions).not.toHaveBeenCalled();
  });

  it("skips the round trip when the store has nothing new", async () => {
    const api = apiStub();

    const outcome = await pullFromHealth(
      bridgeStub({
        readActivity: () => Promise.resolve([]),
        readWeights: () => Promise.resolve([]),
      }),
      api
    );

    expect(outcome).toEqual({
      daysWritten: 0,
      status: "synced",
      weightsWritten: 0,
    });
    expect(api.payloads).toHaveLength(0);
  });

  it("reports a read failure rather than throwing at the caller", async () => {
    const outcome = await pullFromHealth(
      bridgeStub({
        readActivity: () => Promise.reject(new Error("healthkit_unavailable")),
      }),
      apiStub()
    );

    expect(outcome.status).toBe("failed");
  });

  it("asks for a fourteen day window", async () => {
    let asked = "";
    await pullFromHealth(
      bridgeStub({
        readActivity: (since) => {
          asked = since;

          return Promise.resolve([]);
        },
      }),
      apiStub(),
      new Date("2026-09-20T12:00:00.000Z")
    );

    expect(asked).toBe("2026-09-06T12:00:00.000Z");
  });

  it("reaches two years back for the scale alone when asked to backfill", async () => {
    const asked = { activity: "", weights: "" };
    await pullFromHealth(
      bridgeStub({
        readActivity: (since) => {
          asked.activity = since;

          return Promise.resolve([]);
        },
        readWeights: (since) => {
          asked.weights = since;

          return Promise.resolve([]);
        },
      }),
      apiStub(),
      new Date("2026-09-20T12:00:00.000Z"),
      undefined,
      true
    );

    expect(asked).toEqual({
      activity: "2026-09-06T12:00:00.000Z",
      weights: "2024-09-20T12:00:00.000Z",
    });
  });
});

describe("pushMealToHealth", () => {
  const meal = {
    carbG: 56,
    eatenAt: "2026-09-12T19:20:00.000Z",
    fatG: 17,
    id: "m1",
    kcal: 566,
    proteinG: 42,
    title: "Poulet curry",
  };

  it("writes the meal back to the store", async () => {
    let written: MealExport | null = null;

    const ok = await pushMealToHealth(
      bridgeStub({
        writeMeal: (payload) => {
          written = payload;

          return Promise.resolve();
        },
      }),
      meal
    );

    expect(ok).toBe(true);
    expect(written).toEqual(meal);
  });

  it("never rejects when Health itself fails, since nobody awaits the write", async () => {
    // Native failures arrive with no stack; one that escaped became an unhandled rejection.
    const failing = bridgeStub({
      isAvailable: () => Promise.reject(new Error("native")),
    });

    await expect(pushMealToHealth(failing, meal)).resolves.toBe(false);
    await expect(forgetMealInHealth(failing, meal.id)).resolves.toBeUndefined();
    await expect(
      pushWeightToHealth(failing, {
        kg: 74.2,
        measuredAt: "2026-09-12T07:00:00.000Z",
      })
    ).resolves.toBe(false);
  });

  it("swallows a write failure so logging a meal still succeeds", async () => {
    const ok = await pushMealToHealth(
      bridgeStub({
        writeMeal: () => Promise.reject(new Error("denied")),
      }),
      { ...meal, id: "m2" }
    );

    expect(ok).toBe(false);
  });

  it("writes two quick edits one after the other, the latest last", async () => {
    const steps: string[] = [];

    const bridge = bridgeStub({
      writeMeal: async (payload) => {
        steps.push(`start ${payload.kcal}`);
        await sleep(5);
        steps.push(`end ${payload.kcal}`);
      },
    });

    await Promise.all([
      pushMealToHealth(bridge, { ...meal, id: "m3", kcal: 400 }),
      pushMealToHealth(bridge, { ...meal, id: "m3", kcal: 500 }),
      pushMealToHealth(bridge, { ...meal, id: "m3", kcal: 600 }),
    ]);

    // Never two writes at once; whatever was queued behind collapses to the latest.
    for (let index = 0; index < steps.length; index += 2) {
      expect(steps[index]).toMatch(/^start/u);
      expect(steps[index + 1]).toMatch(/^end/u);
    }

    expect(steps.at(-1)).toBe("end 600");
  });

  it("lets a forget wait for the write before it", async () => {
    const steps: string[] = [];

    const bridge = bridgeStub({
      forgetMeal: () => {
        steps.push("forget");

        return Promise.resolve();
      },
      writeMeal: async () => {
        await sleep(5);
        steps.push("write");
      },
    });

    await Promise.all([
      pushMealToHealth(bridge, { ...meal, id: "m4" }),
      forgetMealInHealth(bridge, "m4"),
    ]);

    expect(steps.at(-1)).toBe("forget");
  });
});

describe("connectHealth", () => {
  it("remembers a yes, so the background sync may read", async () => {
    await AsyncStorage.removeMany([
      "gloups.health.connected",
      "gloups.health.lastSync",
    ]);
    expect(await healthConnected()).toBe(false);

    expect(await connectHealth(bridgeStub())).toBe(true);
    expect(await healthConnected()).toBe(true);
  });

  it("remembers nothing on a no", async () => {
    await AsyncStorage.removeMany([
      "gloups.health.connected",
      "gloups.health.lastSync",
    ]);
    await connectHealth(
      bridgeStub({ requestPermissions: () => Promise.resolve(false) })
    );
    expect(await healthConnected()).toBe(false);
  });
});

describe("pushWeightToHealth", () => {
  const reading = { kg: 71.4, measuredAt: "2026-09-29T07:12:40.000Z" };

  it("writes the weigh-in at the instant the server keeps", async () => {
    let written: WeightReading | null = null;

    const ok = await pushWeightToHealth(
      bridgeStub({
        writeWeight: (payload) => {
          written = payload;

          return Promise.resolve();
        },
      }),
      reading
    );

    expect(ok).toBe(true);
    expect(written).toEqual(reading);
  });

  it("swallows a write failure so the weigh-in still counts", async () => {
    const ok = await pushWeightToHealth(
      bridgeStub({
        writeWeight: () => Promise.reject(new Error("denied")),
      }),
      reading
    );

    expect(ok).toBe(false);
  });
});
