import assert from "node:assert/strict";
import { test } from "node:test";

import {
  healthDayBounds,
  summarizeMovement,
} from "@companion/domain/apple-health-movement";
import type { MovementSample } from "@companion/domain/apple-health-movement";

const sample = (options: {
  id: string;
  source: "Phone" | "Watch";
  start: string;
  end: string;
  value: number;
}): MovementSample => ({
  endsAt: options.end,
  id: options.id,
  kind: "steps",
  recordedAt: null,
  source: {
    id: options.source,
    name: options.source,
    productType: options.source,
  },
  startsAt: options.start,
  timeZone: null,
  unit: "count",
  value: options.value,
});

test("watch steps replace phone steps for the same time while phone-only time contributes", () => {
  const bounds = healthDayBounds({
    date: "2026-10-25",
    timeZone: "Europe/Helsinki",
  });

  const samples = [
    sample({
      end: "2026-10-25T06:00:00Z",
      id: "phone",
      source: "Phone",
      start: "2026-10-25T04:00:00Z",
      value: 200,
    }),
    sample({
      end: "2026-10-25T06:00:00Z",
      id: "watch",
      source: "Watch",
      start: "2026-10-25T05:00:00Z",
      value: 120,
    }),
  ];

  const totals = summarizeMovement(
    samples,
    bounds,
    new Date("2026-10-25T08:00:00Z")
  );

  assert.equal(totals.steps?.value, 220);
  assert.deepEqual(
    totals.steps.sources.map(({ name }) => name),
    ["Phone", "Watch"]
  );
  assert.equal(totals.incomplete, true);
});

test("activity is clipped to the selected local day through DST and travel", () => {
  const date = "2026-10-25";
  const helsinki = healthDayBounds({ date, timeZone: "Europe/Helsinki" });
  const newYork = healthDayBounds({ date, timeZone: "America/New_York" });

  const samples = [
    sample({
      end: "2026-10-24T22:00:00Z",
      id: "crossing",
      source: "Watch",
      start: "2026-10-24T20:00:00Z",
      value: 80,
    }),
  ];

  const later = new Date("2026-10-27T00:00:00Z");

  assert.equal(helsinki.end - helsinki.start, 25 * 3600 * 1000);
  assert.equal(summarizeMovement(samples, helsinki, later).steps?.value, 40);
  assert.equal(summarizeMovement(samples, newYork, later).steps, null);
});

test("zero needs a readable measurement; absent movement is unknown", () => {
  const bounds = healthDayBounds({ date: "2026-10-25", timeZone: "UTC" });
  const now = new Date("2026-10-25T12:00:00Z");

  const zero = sample({
    end: "2026-10-25T08:00:00Z",
    id: "zero",
    source: "Watch",
    start: "2026-10-25T07:00:00Z",
    value: 0,
  });

  assert.equal(summarizeMovement([zero], bounds, now).steps?.value, 0);
  assert.equal(summarizeMovement([], bounds, now).steps, null);
  assert.equal(summarizeMovement([zero], bounds, now).activeEnergy, null);
});
