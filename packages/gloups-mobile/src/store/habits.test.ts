import { useHabitsStore } from "./habits";

jest.mock("@/api/client", () => ({
  apiFetch: jest.fn(),
  newRequestId: () => "request-under-test",
}));

jest.mock("./analysis", () => ({ sendOrQueue: jest.fn() }));

import { apiFetch } from "@/api/client";

import { sendOrQueue } from "./analysis";

const mockedFetch = apiFetch as jest.MockedFunction<typeof apiFetch>;
const mockedCreate = sendOrQueue as jest.MockedFunction<typeof sendOrQueue>;

const favorite = {
  id: "f1",
  items: [
    {
      name: "Poisson pané",
      quantity: 120,
      unit: "g",
      grams: 120,
      hidden: false,
      kcal: 228,
      proteinG: 18,
      carbG: 14,
      fatG: 11,
      fiberG: 0.6,
      alcoholG: 0,
    },
  ],
  kind: "meal",
  sourceItemId: null,
  sourceMealId: "m9",
  title: "Poisson pané, gnocchis pesto",
  totalKcal: 557,
};

/** The two calls the list is made of, in the order it makes them. */
function answer(favorites: unknown[], frequent: unknown[]): void {
  mockedFetch.mockImplementation(
    async (path: string) =>
      (path === "/favorites" ? favorites : frequent) as never
  );
}

describe("useHabitsStore", () => {
  beforeEach(() => {
    useHabitsStore.setState({ habits: [], logging: null });
    mockedFetch.mockReset();
    mockedCreate.mockReset();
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

    mockedCreate.mockResolvedValue({
      meal: { id: "new" },
      status: "logged",
    } as never);
    expect(await useHabitsStore.getState().log("f1")).toMatchObject({
      status: "logged",
    });

    expect(mockedCreate).toHaveBeenCalledWith("/meals", {
      eatenAt: expect.any(String),
      items: favorite.items,
      title: "Poisson pané, gnocchis pesto",
    });
  });

  it("repeats a frequent meal from the journal", async () => {
    answer(
      [],
      [{ id: "m2", times: 4, title: "Chocolat chaud", totalKcal: 116 }]
    );
    await useHabitsStore.getState().load();

    mockedCreate.mockResolvedValue({ status: "queued" });
    // Offline, it waits like a photo would, and the screen hears so.
    expect(await useHabitsStore.getState().log("m2")).toEqual({
      status: "queued",
    });

    expect(mockedCreate).toHaveBeenCalledWith("/meals/m2/repeat", {
      mealType: expect.any(String),
    });
  });
});

describe("a starred food", () => {
  it("stands beside the meals and logs as a meal of one line", async () => {
    const food = {
      id: "f2",
      items: [
        {
          name: "Chocolat noir 72 %",
          quantity: 1,
          unit: "carreau",
          grams: null,
          hidden: false,
          kcal: 57,
          proteinG: 1,
          carbG: 3.2,
          fatG: 4.4,
          fiberG: 1.2,
          alcoholG: 0,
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

    mockedCreate.mockResolvedValue({
      meal: { id: "new" },
      status: "logged",
    } as never);
    await useHabitsStore.getState().log("f2");

    expect(mockedCreate).toHaveBeenCalledWith("/meals", {
      eatenAt: expect.any(String),
      items: food.items,
      title: "Chocolat noir 72 %",
    });
  });
});
