import { quotaLabel, useMeStore } from "./me";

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

jest.mock("@/api/client", () => ({ apiFetch: jest.fn() }));

import { DEFAULT_KITCHEN } from "@gloups/contracts";

import { apiFetch } from "@/api/client";

const mockedFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

describe("useMeStore", () => {
  const me = () => ({
    tier: "free",
    profile: { weightKg: 70 },
    analyses: { used: 1, limit: 3, remaining: 2 },
    coach: { used: 0, limit: 5, remaining: 5 },
    kitchen: DEFAULT_KITCHEN,
  });

  beforeEach(() => mockedFetch.mockReset());

  it("reads once for the screens asking together, and keeps the same objects for the same figures", async () => {
    mockedFetch.mockImplementation(async () => me() as never);

    await Promise.all([
      useMeStore.getState().load(),
      useMeStore.getState().load(),
    ]);
    expect(mockedFetch).toHaveBeenCalledTimes(1);
    const profile = useMeStore.getState().profile;

    await useMeStore.getState().load();
    expect(useMeStore.getState().profile).toBe(profile);
    expect(useMeStore.getState().status).toBe("ready");
  });

  it("does not let an older failed save undo a newer choice", async () => {
    let failFirst: (error: Error) => void = () => undefined;
    const firstAnswer = new Promise((_, reject) => (failFirst = reject));
    mockedFetch
      .mockImplementationOnce(() => firstAnswer as never)
      .mockResolvedValueOnce(undefined as never);

    const first = useMeStore
      .getState()
      .saveKitchen({ diet: "vegetarian" } as never);
    const second = useMeStore
      .getState()
      .saveKitchen({ diet: "vegan" } as never);
    failFirst(new Error("network_error"));
    await Promise.all([first, second]);

    expect((useMeStore.getState().kitchen as { diet: string }).diet).toBe(
      "vegan"
    );
    // Sent after the first, carrying the latest choice.
    expect(JSON.parse(String(mockedFetch.mock.calls[1][1]?.body)).diet).toBe(
      "vegan"
    );
  });
});
