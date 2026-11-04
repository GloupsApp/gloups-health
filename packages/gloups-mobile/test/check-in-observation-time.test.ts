import { describe, expect, test } from "bun:test";

import { resolveObservationTime } from "../src/check-in-observation-time";

describe("explicit historical observation time", () => {
  test("resolves a real local time without assuming UTC or a default hour", () => {
    expect(
      resolveObservationTime({
        date: "2026-11-01",
        localTime: "08:45",
        timeZone: "Europe/Helsinki",
      })
    ).toEqual({
      choice: {
        observedAt: "2026-11-01T06:45:00.000Z",
        offset: "UTC+02:00",
      },
      kind: "unique",
    });
    expect(
      resolveObservationTime({
        date: "2026-11-01",
        localTime: "08:45",
        timeZone: "Asia/Kathmandu",
      })
    ).toEqual({
      choice: {
        observedAt: "2026-11-01T03:00:00.000Z",
        offset: "UTC+05:45",
      },
      kind: "unique",
    });
  });

  test("rejects the spring DST gap instead of moving the observation", () => {
    expect(
      resolveObservationTime({
        date: "2026-03-29",
        localTime: "03:30",
        timeZone: "Europe/Helsinki",
      })
    ).toEqual({ kind: "gap" });
  });

  test("offers both real instants for a repeated local time", () => {
    expect(
      resolveObservationTime({
        date: "2026-11-01",
        localTime: "01:30",
        timeZone: "America/New_York",
      })
    ).toEqual({
      choices: [
        {
          observedAt: "2026-11-01T05:30:00.000Z",
          offset: "UTC-04:00",
        },
        {
          observedAt: "2026-11-01T06:30:00.000Z",
          offset: "UTC-05:00",
        },
      ],
      kind: "ambiguous",
    });
  });

  test("handles a half-hour DST repeat and a completely skipped date", () => {
    expect(
      resolveObservationTime({
        date: "2026-04-05",
        localTime: "01:45",
        timeZone: "Australia/Lord_Howe",
      })
    ).toEqual({
      choices: [
        {
          observedAt: "2026-04-04T14:45:00.000Z",
          offset: "UTC+11:00",
        },
        {
          observedAt: "2026-04-04T15:15:00.000Z",
          offset: "UTC+10:30",
        },
      ],
      kind: "ambiguous",
    });
    expect(
      resolveObservationTime({
        date: "2011-12-30",
        localTime: "12:00",
        timeZone: "Pacific/Apia",
      })
    ).toEqual({ kind: "gap" });
  });

  test("accepts an explicitly entered midnight", () => {
    expect(
      resolveObservationTime({
        date: "2028-02-29",
        localTime: "00:00",
        timeZone: "UTC",
      })
    ).toEqual({
      choice: {
        observedAt: "2028-02-29T00:00:00.000Z",
        offset: "UTC+00:00",
      },
      kind: "unique",
    });
  });

  test("requires an exact clock time, valid Gregorian day and known timezone", () => {
    for (const localTime of ["", "9:00", "24:00", "12:60", "12:00:00"]) {
      expect(
        resolveObservationTime({
          date: "2026-11-01",
          localTime,
          timeZone: "Europe/Helsinki",
        })
      ).toEqual({ issue: "time", kind: "invalid" });
    }

    expect(
      resolveObservationTime({
        date: "2026-02-29",
        localTime: "12:00",
        timeZone: "UTC",
      })
    ).toEqual({ issue: "date", kind: "invalid" });
    expect(
      resolveObservationTime({
        date: "2026-11-01",
        localTime: "12:00",
        timeZone: "Synthetic/Unknown",
      })
    ).toEqual({ issue: "time-zone", kind: "invalid" });
  });
});
