import type { DailyHistory } from "@gloups/contracts";

export type HistoryPoint = Extract<
  DailyHistory,
  { state: "ready" }
>["days"][number];

type HealthComparison = Extract<
  HistoryPoint["health"],
  { state: "available" }
>["steps"];

const healthValue = (reading: HealthComparison, unit: string, scale = 1) => {
  if (reading.coverage === "missing") {
    return "No record";
  }

  const qualifications = [
    reading.coverage === "partial" ? "partial records" : null,
    reading.freshness === "stale" ? "older import" : null,
    reading.freshness === "unknown" ? "import time unknown" : null,
    reading.conflicting ? "multiple sources" : null,
  ].filter((detail) => detail !== null);

  const value =
    reading.value === null
      ? "No record"
      : `${Math.round(reading.value / scale).toLocaleString()} ${unit}`;

  return [value, ...qualifications].join(" · ");
};

export const historyObservations = ({
  checkIn,
  health,
  mealCount,
}: HistoryPoint) => ({
  asleep:
    health.state === "available"
      ? healthValue(health.asleepSeconds, "min", 60)
      : "Import unavailable",
  energy: checkIn === null ? "No record" : `${checkIn.energy}/5`,
  meals: mealCount === 0 ? "No record" : `${mealCount} recorded`,
  mood: checkIn === null ? "No record" : `${checkIn.mood}/5`,
  steps:
    health.state === "available"
      ? healthValue(health.steps, "steps")
      : "Import unavailable",
});
