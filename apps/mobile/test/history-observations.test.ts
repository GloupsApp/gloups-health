import { expect, test } from "bun:test";

import { historyObservations } from "../src/history-observations";
import type { HistoryPoint } from "../src/history-observations";

test("history describes measured zero, missing values, and source qualifications", () => {
  const point: HistoryPoint = {
    checkIn: null,
    date: "2026-11-03",
    health: {
      asleepSeconds: {
        conflicting: false,
        coverage: "missing",
        freshness: "unknown",
        value: null,
      },
      state: "available",
      steps: {
        conflicting: true,
        coverage: "partial",
        freshness: "stale",
        value: 0,
      },
    },
    mealCount: 0,
    revision: "a".repeat(64),
  };

  expect(historyObservations(point)).toEqual({
    asleep: "No record",
    energy: "No record",
    meals: "No record",
    mood: "No record",
    steps: "0 steps · partial records · older import · multiple sources",
  });

  expect(
    historyObservations({
      ...point,
      checkIn: { energy: 4, mood: 3 },
      health: { state: "unavailable" },
      mealCount: 1,
    })
  ).toEqual({
    asleep: "Import unavailable",
    energy: "4/5",
    meals: "1 recorded",
    mood: "3/5",
    steps: "Import unavailable",
  });
});
