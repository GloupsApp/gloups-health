import type { Meal } from "@gloups/contracts";

import { groupByDay, useHistoryStore, useMealSearchStore } from "./history";

jest.mock("@/api/client", () => ({ apiFetch: jest.fn() }));

import { apiFetch } from "@/api/client";

const mockedFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;

const meal = (iso: string, kcal: number): Meal => ({
  id: iso,
  eatenAt: new Date(iso),
  mealType: "lunch",
  source: "text",
  status: "analyzed",
  hasPhoto: false,
  photos: [],
  title: "Repas",
  totalKcal: kcal,
  kcalLow: kcal - 40,
  kcalHigh: kcal + 40,
  proteinG: 10,
  carbG: 10,
  fatG: 10,
  fiberG: 3,
  alcoholG: 0,
  model: "claude-opus-5",
  scale: null,
  scaleFactor: 1,
  eatenShare: 1,
  items: [],
});

const now = new Date(2026, 8, 10, 18, 0);

describe("groupByDay", () => {
  it("gathers a day and adds its meals up", () => {
    const groups = groupByDay(
      [meal("2026-09-10T08:00:00", 400), meal("2026-09-10T13:00:00", 600)],
      now
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].totalKcal).toBe(1000);
    expect(groups[0].meals).toHaveLength(2);
  });

  it("names today and yesterday rather than dating them", () => {
    const groups = groupByDay(
      [meal("2026-09-10T08:00:00", 400), meal("2026-09-09T08:00:00", 300)],
      now
    );

    expect(groups[0].label).toBe("Aujourd'hui");
    expect(groups[1].label).toBe("Hier");
  });

  it("spells older days out in French", () => {
    const groups = groupByDay([meal("2026-09-05T08:00:00", 400)], now);
    expect(groups[0].label).toBe("samedi 5 septembre");
  });

  it("keeps the order it was given", () => {
    const groups = groupByDay(
      [
        meal("2026-09-10T08:00:00", 1),
        meal("2026-09-08T08:00:00", 2),
        meal("2026-09-09T08:00:00", 3),
      ],
      now
    );

    expect(groups.map((group) => group.date)).toEqual([
      "2026-09-10",
      "2026-09-08",
      "2026-09-09",
    ]);
  });

  it("returns nothing for an empty history", () => {
    expect(groupByDay([], now)).toEqual([]);
  });
});

describe("the search", () => {
  const page = (...meals: Meal[]) => ({
    meals: meals.map((one) => ({ ...one, eatenAt: one.eatenAt.toISOString() })),
    nextBefore: "cursor",
    objectives: {},
  });

  beforeEach(() => mockedFetch.mockReset());

  it("shows the newest query whichever answer comes back last", async () => {
    let answerOld: (value: unknown) => void = () => undefined;
    const oldAnswer = new Promise((resolve) => (answerOld = resolve));
    mockedFetch
      .mockImplementationOnce(() => oldAnswer as never)
      .mockResolvedValueOnce(page(meal("2026-09-10T08:00:00", 200)) as never);

    const old = useMealSearchStore.getState().load("po");
    await useMealSearchStore.getState().load("pomme");
    answerOld(page(meal("2026-09-09T08:00:00", 999)));
    await old;

    expect(
      useMealSearchStore.getState().meals.map((one) => one.totalKcal)
    ).toEqual([200]);
  });

  it("drops a page asked for a query since replaced", async () => {
    mockedFetch.mockResolvedValueOnce(
      page(meal("2026-09-10T08:00:00", 100)) as never
    );
    await useMealSearchStore.getState().load("riz");

    let answerMore: (value: unknown) => void = () => undefined;
    const moreAnswer = new Promise((resolve) => (answerMore = resolve));
    mockedFetch
      .mockImplementationOnce(() => moreAnswer as never)
      .mockResolvedValueOnce(page(meal("2026-09-10T09:00:00", 200)) as never);
    const more = useMealSearchStore.getState().loadMore();
    await useMealSearchStore.getState().load("pâtes");
    answerMore(page(meal("2026-09-01T08:00:00", 300)));
    await more;

    expect(
      useMealSearchStore.getState().meals.map((one) => one.totalKcal)
    ).toEqual([200]);
  });

  it("leaves the journal alone", async () => {
    useHistoryStore.setState({
      meals: [meal("2026-09-10T08:00:00", 5)],
      query: "",
    });
    mockedFetch.mockResolvedValueOnce(page() as never);

    await useMealSearchStore.getState().load("café");

    expect(useHistoryStore.getState().meals).toHaveLength(1);
  });
});
