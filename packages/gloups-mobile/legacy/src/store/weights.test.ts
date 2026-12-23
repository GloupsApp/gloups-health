import { fakeServer, settled } from "./testing/fake-server";
import { useWeightsStore } from "./weights";

const { api: mockedFetch } = fakeServer();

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
  });

  it("takes a weigh-in off at once and writes it back at its own instant", async () => {
    mockedFetch.mockResolvedValue(undefined);
    const gone = useWeightsStore.getState().remove(typed);
    expect(useWeightsStore.getState().weights).toEqual([synced]);
    expect(await gone).toBe(true);
    expect(mockedFetch).toHaveBeenCalledWith(
      "/health/weight/w2",
      expect.objectContaining({ method: "DELETE" })
    );

    mockedFetch.mockImplementation((_path, init) =>
      Promise.resolve(
        init.method === "POST"
          ? { ok: true }
          : { weights: [{ ...typed, id: "w3" }, synced] }
      )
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
    // The list is read again behind the answer, which gives the entry its new id.
    await settled();
    expect(
      useWeightsStore.getState().weights.map((weight) => weight.id)
    ).toEqual(["w3", "w1"]);
  });

  it("reads the profile again once a correction lands, its weight follows the scale", async () => {
    mockedFetch.mockResolvedValue(undefined);
    expect(await useWeightsStore.getState().correct("w2", 81.5)).toBe(true);
    await settled();
    expect(
      mockedFetch.mock.calls.filter(([path]) => path === "/me")
    ).toHaveLength(1);
  });

  it("puts the old figure back when a correction is refused", async () => {
    mockedFetch.mockRejectedValue(new Error("api_error_400"));
    expect(await useWeightsStore.getState().correct("w2", 81.5)).toBe(false);
    expect(useWeightsStore.getState().weights[0].kg).toBe(82.1);
  });
});
