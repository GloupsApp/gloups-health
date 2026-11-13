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
  kind: "meal",
  title: "Poisson pané, gnocchis pesto",
  totalKcal: 557,
  sourceMealId: "m9",
  sourceItemId: null,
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
      [{ id: "m2", title: "Chocolat chaud", totalKcal: 116, times: 4 }]
    );

    await useHabitsStore.getState().load();
    const habits = useHabitsStore.getState().habits;

    expect(habits.map((habit) => habit.title)).toEqual([
      "Poisson pané, gnocchis pesto",
      "Chocolat chaud",
    ]);
    expect(habits[0]).toMatchObject({ favorite: true, detail: "1 aliment" });
    expect(habits[1]).toMatchObject({ favorite: false, detail: "4 fois" });
  });

  it("says a habit once, however it earned its place", async () => {
    answer(
      [favorite],
      [
        {
          id: "m9",
          title: "Poisson pané, gnocchis pesto",
          totalKcal: 557,
          times: 3,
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
      status: "logged",
      meal: { id: "new" },
    } as never);
    expect(await useHabitsStore.getState().log("f1")).toMatchObject({
      status: "logged",
    });

    expect(mockedCreate).toHaveBeenCalledWith("/meals", {
      title: "Poisson pané, gnocchis pesto",
      items: favorite.items,
      eatenAt: expect.any(String),
    });
  });

  it("repeats a frequent meal from the journal", async () => {
    answer(
      [],
      [{ id: "m2", title: "Chocolat chaud", totalKcal: 116, times: 4 }]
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
      kind: "food" as const,
      title: "Chocolat noir 72 %",
      totalKcal: 57,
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
      sourceMealId: "m1",
      sourceItemId: "i1",
      uses: 0,
      lastUsedAt: null,
    };

    answer([food], []);
    await useHabitsStore.getState().load();

    const [habit] = useHabitsStore.getState().habits;
    expect(habit.title).toBe("Chocolat noir 72 %");
    expect(habit.detail).toBe("1 carreau");

    mockedCreate.mockResolvedValue({
      status: "logged",
      meal: { id: "new" },
    } as never);
    await useHabitsStore.getState().log("f2");

    expect(mockedCreate).toHaveBeenCalledWith("/meals", {
      title: "Chocolat noir 72 %",
      items: food.items,
      eatenAt: expect.any(String),
    });
  });
});
