import AsyncStorage from "@react-native-async-storage/async-storage";

import { todayKey, useDayStore } from "./day";

jest.mock("@/api/client", () => ({ apiFetch: jest.fn(), apiText: jest.fn() }));
jest.mock("@/lib/widget", () => ({ shareDay: jest.fn() }));

import { apiText } from "@/api/client";

const mockedText = apiText as jest.MockedFunction<typeof apiText>;

const macro = { consumedG: 0, targetG: 100 };
const summary = (remainingKcal: number) =>
  JSON.stringify({
    budgetKcal: 1800,
    baseBudgetKcal: 1800,
    activeKcal: 0,
    steps: 0,
    objectiveSource: "estimated",
    consumedKcal: 1800 - remainingKcal,
    remainingKcal,
    protein: macro,
    carb: macro,
    fat: macro,
    fiber: macro,
    alcoholG: 0,
    pendingCount: 0,
    meals: [],
  });

describe("todayKey", () => {
  it("formats a local date as YYYY-MM-DD", () => {
    expect(todayKey(new Date(2026, 8, 9))).toBe("2026-09-09");
  });

  it("pads single digit months and days", () => {
    expect(todayKey(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});

describe("useDayStore.load", () => {
  beforeEach(() => {
    useDayStore.setState(useDayStore.getInitialState(), true);
    useDayStore.getState().invalidate();
    mockedText.mockReset();
  });

  it("reads once for the screens asking at the same moment", async () => {
    mockedText.mockResolvedValue(summary(500));

    await Promise.all([
      useDayStore.getState().load("2026-09-10"),
      useDayStore.getState().load("2026-09-10"),
    ]);

    expect(mockedText).toHaveBeenCalledTimes(1);
    expect(useDayStore.getState()).toMatchObject({
      status: "ready",
      date: "2026-09-10",
    });
  });

  it("keeps the same summary object when the day did not change", async () => {
    mockedText.mockResolvedValue(summary(500));
    await useDayStore.getState().load("2026-09-10");
    const first = useDayStore.getState().summary;

    await useDayStore.getState().load("2026-09-10");

    expect(useDayStore.getState().summary).toBe(first);
  });

  it("drops an answer sent before a local change, so a deleted meal stays deleted", async () => {
    let answerOld: (raw: string) => void = () => undefined;
    const oldAnswer = new Promise<string>((resolve) => (answerOld = resolve));
    mockedText
      .mockImplementationOnce(() => oldAnswer)
      .mockResolvedValueOnce(summary(700));

    const old = useDayStore.getState().load("2026-09-10");
    useDayStore.getState().invalidate();
    await useDayStore.getState().load("2026-09-10");
    answerOld(summary(100));
    await old;

    expect(useDayStore.getState().summary?.remainingKcal).toBe(700);
  });

  it("keeps the day on screen through a failed refresh", async () => {
    mockedText
      .mockResolvedValueOnce(summary(500))
      .mockRejectedValueOnce(new Error("network_error"));
    await useDayStore.getState().load("2026-09-10");

    await useDayStore.getState().load("2026-09-10");

    expect(useDayStore.getState()).toMatchObject({
      status: "error",
      trouble: "network",
    });
    expect(useDayStore.getState().summary?.remainingKcal).toBe(500);
  });

  it("draws today from the last answer kept on the phone before the network speaks", async () => {
    const today = todayKey();
    await AsyncStorage.setItem(
      "gloups.day",
      JSON.stringify({ date: today, raw: summary(321) })
    );
    mockedText.mockReturnValueOnce(new Promise(() => undefined));

    void useDayStore.getState().load(today);
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(useDayStore.getState()).toMatchObject({
      status: "ready",
      date: today,
    });
    expect(useDayStore.getState().summary?.remainingKcal).toBe(321);
  });
});
