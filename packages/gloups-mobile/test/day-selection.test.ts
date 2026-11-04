import { describe, expect, test } from "bun:test";

import { dayLabel, localDay, moveDay, sameDay } from "../src/day-selection";

describe("calendar day selection", () => {
  test("selects the actual local date on each side of midnight", () => {
    const before = localDay(
      new Date("2026-11-02T21:59:59Z"),
      "Europe/Helsinki"
    );

    const after = localDay(new Date("2026-11-02T22:00:00Z"), "Europe/Helsinki");
    expect(before.date).toBe("2026-11-02");
    expect(after.date).toBe("2026-11-03");
    expect(sameDay(before, after)).toBe(false);
    expect(before).toEqual({ date: "2026-11-02", timeZone: "Europe/Helsinki" });
  });

  test("keeps the selected timezone explicit when the device changes zones", () => {
    const instant = new Date("2026-11-02T22:30:00Z");
    const selection = localDay(instant, "Europe/Helsinki");
    const deviceDay = localDay(instant, "America/New_York");
    expect(sameDay(selection, deviceDay)).toBe(false);
    expect(selection).toEqual({
      date: "2026-11-03",
      timeZone: "Europe/Helsinki",
    });
  });

  test("moves Gregorian calendar dates through leap days and DST", () => {
    expect(
      moveDay({ date: "2028-02-28", timeZone: "Europe/Helsinki" }, 1)
    ).toEqual({
      date: "2028-02-29",
      timeZone: "Europe/Helsinki",
    });
    expect(
      moveDay({ date: "2026-03-29", timeZone: "Europe/Helsinki" }, -1).date
    ).toBe("2026-03-28");
    expect(dayLabel({ date: "2026-11-02", timeZone: "Pacific/Auckland" })).toBe(
      "Monday, November 2, 2026"
    );
  });
});
