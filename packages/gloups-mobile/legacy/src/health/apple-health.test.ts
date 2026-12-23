import { queryQuantitySamples } from "@kingstinct/react-native-healthkit";

import { appleHealthBridge } from "./apple-health";

jest.mock("@kingstinct/react-native-healthkit", () => ({
  queryQuantitySamples: jest.fn(),
}));

const query = jest.mocked(queryQuantitySamples);

/** A weigh-in on the phone's own clock. */
const sample = (hour: number, day: number, kg: number) => ({
  quantity: kg,
  startDate: new Date(2026, 11, day, hour, 30),
});

describe("readWeights", () => {
  it("keeps the latest weigh-in of each local day, oldest day first", async () => {
    // SAFETY: readWeights reads only quantity and startDate from each sample.
    query.mockResolvedValue([
      sample(7, 8, 72.4),
      sample(21, 8, 73.06),
      sample(7, 9, 72.2),
    ] as unknown as Awaited<ReturnType<typeof queryQuantitySamples>>);

    const weights = await appleHealthBridge.readWeights(
      "2026-12-01T00:00:00.000Z"
    );

    expect(query).toHaveBeenCalledWith(
      "HKQuantityTypeIdentifierBodyMass",
      expect.objectContaining({ ascending: true })
    );
    expect(weights).toEqual([
      { kg: 73.1, measuredAt: new Date(2026, 11, 8, 21, 30).toISOString() },
      { kg: 72.2, measuredAt: new Date(2026, 11, 9, 7, 30).toISOString() },
    ]);
  });
});
