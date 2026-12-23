import { setHealthBridge } from "@/health/bridge";

import { useHabitsStore } from "./habits";
import { fakeServer } from "./testing/fake-server";

const { api: mockedFetch } = fakeServer();

const favorite = {
  id: "f1",
  items: [
    {
      alcoholG: 0,
      carbG: 14,
      fatG: 11,
      fiberG: 0.6,
      grams: 120,
      hidden: false,
      kcal: 228,
      name: "Poisson pané",
      proteinG: 18,
      quantity: 120,
      unit: "g",
    },
  ],
  kind: "meal",
  sourceItemId: null,
  sourceMealId: "m9",
  title: "Poisson pané, gnocchis pesto",
  totalKcal: 557,
};

/** The meal the server writes for a log. */
const logged = {
  alcoholG: 0,
  carbG: 10,
  eatenAt: "2026-09-10T12:00:00.000Z",
  eatenShare: 1,
  fatG: 10,
  fiberG: 3,
  hasPhoto: false,
  id: "new",
  items: [],
  kcalHigh: 597,
  kcalLow: 517,
  mealType: "lunch",
  model: null,
  photos: [],
  proteinG: 10,
  scale: null,
  scaleFactor: 1,
  source: "text",
  status: "analyzed",
  title: "Poisson pané, gnocchis pesto",
  totalKcal: 557,
};

/** The two calls the list is made of, and what any log of a habit gets back. */
const answer = (
  favorites: unknown[],
  frequent: unknown[],
  log: () => Promise<typeof logged> = () => Promise.resolve(logged)
): void => {
  mockedFetch.mockImplementation((path) => {
    if (path === "/favorites") {
      return Promise.resolve(favorites);
    }

    if (path === "/meals/frequent") {
      return Promise.resolve(frequent);
    }

    return log();
  });
};

/** The body sent to a path, as the server read it. */
const sentTo = (path: string) => {
  const call = mockedFetch.mock.calls.find(([sent]) => sent === path);

  return call === undefined ? undefined : JSON.parse(String(call[1].body));
};

beforeAll(() => setHealthBridge(null));

describe("useHabitsStore", () => {
  beforeEach(() => {
    useHabitsStore.setState({ habits: [], logging: null });
    mockedFetch.mockReset();
  });

  it("puts what is pinned before what is merely repeated", async () => {
    answer(
      [favorite],
      [{ id: "m2", times: 4, title: "Chocolat chaud", totalKcal: 116 }]
    );

    await useHabitsStore.getState().load();
    const { habits } = useHabitsStore.getState();

    expect(habits.map((habit) => habit.title)).toEqual([
      "Poisson pané, gnocchis pesto",
      "Chocolat chaud",
    ]);
    expect(habits[0]).toMatchObject({ detail: "1 aliment", favorite: true });
    expect(habits[1]).toMatchObject({ detail: "4 fois", favorite: false });
  });

  it("says a habit once, however it earned its place", async () => {
    answer(
      [favorite],
      [
        {
          id: "m9",
          times: 3,
          title: "Poisson pané, gnocchis pesto",
          totalKcal: 557,
        },
      ]
    );

    await useHabitsStore.getState().load();

    expect(useHabitsStore.getState().habits).toHaveLength(1);
    expect(useHabitsStore.getState().habits[0].favorite).toBe(true);
  });

  it("logs a pinned meal from its own lines, without the model", async () => {
    answer([favorite], []);
    await useHabitsStore.getState().load();

    expect(await useHabitsStore.getState().log("f1")).toMatchObject({
      status: "logged",
    });

    expect(sentTo("/meals")).toEqual({
      eatenAt: expect.any(String),
      items: favorite.items,
      requestId: expect.any(String),
      title: "Poisson pané, gnocchis pesto",
    });
  });

  it("repeats a frequent meal from the journal", async () => {
    answer(
      [],
      [{ id: "m2", times: 4, title: "Chocolat chaud", totalKcal: 116 }],
      () => Promise.reject(new Error("network_error"))
    );
    await useHabitsStore.getState().load();

    // Offline, it waits like a photo would, and the screen hears so.
    expect(await useHabitsStore.getState().log("m2")).toEqual({
      status: "queued",
    });

    expect(sentTo("/meals/m2/repeat")).toEqual({
      mealType: expect.any(String),
      requestId: expect.any(String),
    });
  });
});

describe("a starred food", () => {
  beforeEach(() => mockedFetch.mockReset());

  it("stands beside the meals and logs as a meal of one line", async () => {
    const food = {
      id: "f2",
      items: [
        {
          alcoholG: 0,
          carbG: 3.2,
          fatG: 4.4,
          fiberG: 1.2,
          grams: null,
          hidden: false,
          kcal: 57,
          name: "Chocolat noir 72 %",
          proteinG: 1,
          quantity: 1,
          unit: "carreau",
        },
      ],
      kind: "food" as const,
      lastUsedAt: null,
      sourceItemId: "i1",
      sourceMealId: "m1",
      title: "Chocolat noir 72 %",
      totalKcal: 57,
      uses: 0,
    };

    answer([food], []);
    await useHabitsStore.getState().load();

    const [habit] = useHabitsStore.getState().habits;
    expect(habit.title).toBe("Chocolat noir 72 %");
    expect(habit.detail).toBe("1 carreau");

    await useHabitsStore.getState().log("f2");

    expect(sentTo("/meals")).toEqual({
      eatenAt: expect.any(String),
      items: food.items,
      requestId: expect.any(String),
      title: "Chocolat noir 72 %",
    });
  });
});
