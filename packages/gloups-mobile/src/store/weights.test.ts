import { useWeightsStore } from "./weights";

jest.mock("@/api/client", () => ({ apiFetch: jest.fn() }));

jest.mock("./progress", () => ({
  useProgressStore: { getState: () => ({ load: jest.fn() }) },
}));

const mockLoadMe = jest.fn();

jest.mock("./me", () => ({
  useMeStore: { getState: () => ({ load: mockLoadMe }) },
}));

import { apiFetch } from "@/api/client";

const mockedFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

const typed = {
  id: "w2",
  kg: 82.1,
  measuredAt: "2026-10-06T06:30:00.000Z",
  source: "MANUAL" as const,
};

const synced = {
  id: "w1",
  kg: 82.4,
  measuredAt: "2026-10-05T06:30:00.000Z",
  source: "HEALTH" as const,
};

describe("useWeightsStore", () => {
  beforeEach(() => {
    useWeightsStore.setState({ weights: [typed, synced] });
    mockedFetch.mockReset();
    mockLoadMe.mockReset();
  });

  it("takes a weigh-in off at once and writes it back at its own instant", async () => {
    mockedFetch.mockResolvedValue(undefined as never);
    const gone = useWeightsStore.getState().remove(typed);
    expect(useWeightsStore.getState().weights).toEqual([synced]);
    expect(await gone).toBe(true);
    expect(mockedFetch).toHaveBeenCalledWith("/health/weight/w2", {
      method: "DELETE",
    });

    mockedFetch.mockImplementation(
      async (path, init) =>
        (init?.method === "POST"
          ? { ok: true }
          : { weights: [{ ...typed, id: "w3" }, synced] }) as never
    );
    expect(await useWeightsStore.getState().restore(typed)).toBe(true);
    expect(mockedFetch).toHaveBeenCalledWith(
      "/health/weight",
      expect.objectContaining({
        body: JSON.stringify({
          kg: 82.1,
          measuredAt: "2026-10-06T06:30:00.000Z",
        }),
        method: "POST",
      })
    );
    expect(
      useWeightsStore.getState().weights.map((weight) => weight.id)
    ).toEqual(["w3", "w1"]);
  });

  it("reads the profile again once a correction lands, its weight follows the scale", async () => {
    mockedFetch.mockResolvedValue(undefined as never);
    expect(await useWeightsStore.getState().correct("w2", 81.5)).toBe(true);
    expect(mockLoadMe).toHaveBeenCalledTimes(1);
  });

  it("puts the old figure back when a correction is refused", async () => {
    mockedFetch.mockRejectedValue(new Error("api_error_400"));
    expect(await useWeightsStore.getState().correct("w2", 81.5)).toBe(false);
    expect(useWeightsStore.getState().weights[0].kg).toBe(82.1);
  });
});
