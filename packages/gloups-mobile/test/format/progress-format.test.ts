import { describe, expect, it } from "@effect/vitest";
import { atWallClock } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";

import {
  formatArrival,
  formatDay,
  formatFullReadingDay,
  formatKg,
  formatReadingDay,
  formatRoughArrival,
  formatShortDay,
  formatSignedKg,
  formatTargetKg,
} from "../../src/format/progress-format.ts";

const NOW = Date.UTC(2026, 9, 6, 9);
const ENGLISH = { language: "en", now: NOW } as const;
const FRENCH = { language: "fr", now: NOW } as const;
const PHONE_ZONE = new Intl.DateTimeFormat().resolvedOptions().timeZone;

describe("kilos", () => {
  it("have one decimal, and a true minus", () => {
    expect([
      formatKg(72.45, "en"),
      formatKg(72, "fr"),
      formatKg(-0.4, "fr"),
    ]).toStrictEqual(["72.5", "72,0", "\u22120,4"]);
  });

  it("show the sign of a change, and none when nothing moved", () => {
    expect(Arr.map([0.4, -0.4, 0], formatSignedKg("en"))).toStrictEqual([
      "+0.4",
      "\u22120.4",
      "0.0",
    ]);
  });

  it("show a target as it was chosen", () => {
    expect(Arr.map([75, 72.5, 100], formatTargetKg("fr"))).toStrictEqual([
      "75",
      "72,5",
      "100",
    ]);
  });
});

describe("days", () => {
  it("name a weigh-in's day on the phone's clock", () => {
    // Late enough that another zone would already be on the next day.
    const at = atWallClock("2026-10-05", 23 * 60 + 50, PHONE_ZONE);

    expect([
      formatReadingDay(at, "en"),
      formatReadingDay(at, "fr"),
      formatFullReadingDay(at, "en"),
      formatFullReadingDay(at, "fr"),
    ]).toStrictEqual([
      "Mon, Oct 5",
      "Lun. 5 oct.",
      "Monday, October 5",
      "lundi 5 octobre",
    ]);
  });

  it("carry a year only when far from now", () => {
    expect([
      formatDay("2027-01-12", ENGLISH),
      formatDay("2027-01-12", FRENCH),
      formatDay("2027-10-06", ENGLISH),
      formatDay("2027-10-06", FRENCH),
      formatDay("2025-10-06", ENGLISH),
    ]).toStrictEqual([
      "January 12",
      "12 janvier",
      "October 6, 2027",
      "6 octobre 2027",
      "October 6, 2025",
    ]);
  });

  it("rank the first of a month in French", () => {
    const first = atWallClock("2026-10-01", 12 * 60, PHONE_ZONE);

    expect([
      formatDay("2027-01-01", FRENCH),
      formatDay("2027-01-01", ENGLISH),
      formatShortDay("2026-10-01", "fr"),
      formatReadingDay(first, "fr"),
      formatFullReadingDay(first, "fr"),
      formatArrival(
        { earliest: "2027-02-01", latest: "2027-02-20", onDate: "2027-02-10" },
        FRENCH
      ),
    ]).toStrictEqual([
      "1er janvier",
      "January 1",
      "1er oct.",
      "Jeu. 1er oct.",
      "jeudi 1er octobre",
      "entre le 1er et le 20 février",
    ]);
  });

  it("shorten where room is short", () => {
    expect([
      formatShortDay("2026-09-12", "en"),
      formatShortDay("2026-09-12", "fr"),
    ]).toStrictEqual(["Sep 12", "12 sept."]);
  });
});

describe("the date a target is reached", () => {
  const OPEN = {
    earliest: "2027-02-03",
    latest: null,
    onDate: "2027-02-25",
  };

  const SURE = {
    earliest: "2027-02-03",
    latest: "2027-02-03",
    onDate: "2027-02-03",
  };

  const MONTH = { ...SURE, latest: "2027-02-20" };
  const SEASON = { ...OPEN, latest: "2027-04-20" };
  const YEAR = { ...OPEN, latest: "2028-02-20" };

  it.each([
    ["is open-ended", OPEN, "from February 3 on", "à partir du 3 février"],
    ["is one day", SURE, "around February 3", "vers le 3 février"],
    [
      "is a range in one month",
      MONTH,
      "between February 3 and February 20",
      "entre le 3 et le 20 février",
    ],
    [
      "is a range over months",
      SEASON,
      "between February 3 and April 20",
      "entre le 3 février et le 20 avril",
    ],
    [
      "never takes a year for a month",
      YEAR,
      "between February 3 and February 20, 2028",
      "entre le 3 février et le 20 février 2028",
    ],
  ])("%s", (_, projection, english, french) => {
    expect([
      formatArrival(projection, ENGLISH),
      formatArrival(projection, FRENCH),
    ]).toStrictEqual([english, french]);
  });

  it("is said by part of the month where room is short", () => {
    const rough = Arr.map(
      ["2027-02-10", "2027-02-20", "2027-02-21"],
      (onDate) => formatRoughArrival({ ...SEASON, onDate }, ENGLISH)
    );

    expect(rough).toStrictEqual([
      "in early February",
      "in mid-February",
      "in late February",
    ]);

    expect(formatRoughArrival(SEASON, FRENCH)).toBe("vers fin février");
  });

  it("is said in full there too when it is one month, or open-ended", () => {
    expect([
      formatRoughArrival(MONTH, ENGLISH),
      formatRoughArrival(OPEN, ENGLISH),
    ]).toStrictEqual([
      "between February 3 and February 20",
      "from February 3 on",
    ]);
  });
});
