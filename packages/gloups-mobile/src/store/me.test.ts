import { DEFAULT_KITCHEN } from "@gloups/contracts";

import { quotaLabel, useMeStore } from "./me";
import { fakeServer } from "./testing/fake-server";

const { api: mockedFetch } = fakeServer();

describe("quotaLabel", () => {
  it("says nothing at all when the plan is unlimited", () => {
    expect(quotaLabel({ remaining: null })).toBeNull();
  });

  it("agrees the noun with the count", () => {
    expect(quotaLabel({ remaining: 1 })).toBe("1 analyse restante aujourd'hui");
    expect(quotaLabel({ remaining: 2 })).toBe(
      "2 analyses restantes aujourd'hui"
    );
  });

  it("has its own wording once the last one is gone", () => {
    expect(quotaLabel({ remaining: 0 })).toBe(
      "Plus d'analyse aujourd'hui, retour demain matin"
    );
  });

  it("says nothing when nothing is known yet", () => {
    expect(quotaLabel(null)).toBeNull();
  });
});

const me = {
  analyses: { limit: 3, remaining: 2, used: 1 },
  coach: { limit: 5, remaining: 5, used: 0 },
  kitchen: DEFAULT_KITCHEN,
  profile: { weightKg: 70 },
  tier: "free",
};

describe("useMeStore", () => {
  beforeEach(() => mockedFetch.mockReset());

  it("reads once for the screens asking together, and keeps the same objects for the same figures", async () => {
    mockedFetch.mockResolvedValue(me);

    await Promise.all([
      useMeStore.getState().load(),
      useMeStore.getState().load(),
    ]);
    expect(mockedFetch).toHaveBeenCalledTimes(1);
    const { profile } = useMeStore.getState();

    await useMeStore.getState().load();
    expect(useMeStore.getState().profile).toBe(profile);
    expect(useMeStore.getState().status).toBe("ready");
  });

  it("does not let an older failed save undo a newer choice", async () => {
    const firstAnswer = Promise.withResolvers<unknown>();
    mockedFetch
      .mockReturnValueOnce(firstAnswer.promise)
      .mockResolvedValueOnce(undefined);

    const first = useMeStore.getState().saveKitchen({ diet: "vegetarian" });
    const second = useMeStore.getState().saveKitchen({ diet: "vegan" });

    firstAnswer.reject(new Error("network_error"));
    await Promise.all([first, second]);

    expect(useMeStore.getState().kitchen.diet).toBe("vegan");
    // Sent after the first, carrying the latest choice.
    expect(JSON.parse(String(mockedFetch.mock.calls[1][1]?.body)).diet).toBe(
      "vegan"
    );
  });
});
