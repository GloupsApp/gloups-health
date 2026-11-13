import { mealSchema, parse } from "@gloups/contracts";

import { useDayStore } from "./day";
import { useHistoryStore } from "./history";
import { useMealStore } from "./meal";
import { fakeServer } from "./testing/fake-server";

const { api: mockedFetch } = fakeServer();

const meal = {
  carbG: 56,
  eatenAt: "2026-09-10T19:20:00.000Z",
  fatG: 17,
  id: "m1",
  items: [],
  kcalHigh: 628,
  kcalLow: 504,
  mealType: "dinner",
  proteinG: 42,
  source: "photo",
  status: "analyzed",
  title: "Poulet curry",
  totalKcal: 566,
};

describe("useMealStore", () => {
  beforeEach(() => {
    useMealStore.getState().reset();
    mockedFetch.mockReset();
  });

  it("tells a deleted meal apart from a broken call", async () => {
    mockedFetch.mockRejectedValue(new Error("api_error_404"));
    await useMealStore.getState().load("m1");
    expect(useMealStore.getState().status).toBe("gone");

    mockedFetch.mockRejectedValue(new Error("api_error_500"));
    await useMealStore.getState().load("m1");
    expect(useMealStore.getState().status).toBe("error");
  });

  it("moves the meal to another slot straight away", async () => {
    mockedFetch.mockResolvedValue(meal);
    await useMealStore.getState().load("m1");

    mockedFetch.mockResolvedValue({ ...meal, mealType: "lunch" });
    await useMealStore.getState().setMealType("lunch");

    expect(useMealStore.getState().meal?.mealType).toBe("lunch");
  });

  it("puts the meal back when the move fails", async () => {
    mockedFetch.mockResolvedValue(meal);
    await useMealStore.getState().load("m1");

    mockedFetch.mockRejectedValue(new Error("api_error_500"));
    await useMealStore.getState().setMealType("lunch");

    expect(useMealStore.getState().meal?.mealType).toBe("dinner");
  });

  it("does nothing when the slot is already the right one", async () => {
    mockedFetch.mockResolvedValue(meal);
    await useMealStore.getState().load("m1");
    mockedFetch.mockClear();

    await useMealStore.getState().setMealType("dinner");
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  it("replaces the meal with the corrected one", async () => {
    mockedFetch.mockResolvedValue(meal);
    await useMealStore.getState().load("m1");

    mockedFetch.mockResolvedValue({ meal: { ...meal, totalKcal: 320 } });
    await useMealStore.getState().correct("bien plus petit");

    expect(useMealStore.getState().meal?.totalKcal).toBe(320);
    expect(useMealStore.getState().status).toBe("ready");
  });

  it("reports whether the deletion went through", async () => {
    mockedFetch.mockResolvedValue(undefined);
    await expect(useMealStore.getState().remove("m1")).resolves.toBe(true);

    mockedFetch.mockRejectedValue(new Error("api_error_500"));
    await expect(useMealStore.getState().remove("m1")).resolves.toBe(false);
  });

  it("deletes by id, so it still works once the screen has closed", async () => {
    mockedFetch.mockResolvedValue(undefined);
    useMealStore.getState().reset();

    await expect(useMealStore.getState().remove("m1")).resolves.toBe(true);
    expect(mockedFetch).toHaveBeenCalledWith(
      "/meals/m1",
      expect.objectContaining({ method: "DELETE" })
    );
  });

  it("takes the meal out of the journal before the server has answered", async () => {
    const kept = parse(mealSchema, { ...meal, id: "m2" });
    const gone = parse(mealSchema, meal);
    // SAFETY: a removal reads nothing of the day but its meals.
    useDayStore.setState({ summary: { meals: [gone, kept] } as never });
    useHistoryStore.setState({ meals: [gone, kept] });
    const answer = Promise.withResolvers<unknown>();

    mockedFetch.mockReturnValue(answer.promise);

    const removal = useMealStore.getState().remove("m1");

    expect(
      useDayStore.getState().summary?.meals.map((entry) => entry.id)
    ).toEqual(["m2"]);
    expect(useHistoryStore.getState().meals.map((entry) => entry.id)).toEqual([
      "m2",
    ]);
    answer.resolve(undefined);
    await removal;
  });
});
