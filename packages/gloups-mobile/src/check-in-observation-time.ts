import { companionDayParamsSchema } from "@gloups/shared/contracts";

import type { DaySelection } from "./day-selection";

export interface ObservationTimeChoice {
  observedAt: string;
  offset: string;
}

export type ObservationTimeResolution =
  | { kind: "invalid"; issue: "date" | "time" | "time-zone" }
  | { kind: "gap" }
  | { kind: "unique"; choice: ObservationTimeChoice }
  | {
      kind: "ambiguous";
      choices: [
        ObservationTimeChoice,
        ObservationTimeChoice,
        ...ObservationTimeChoice[],
      ];
    };

const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;

const wallClock = (formatter: Intl.DateTimeFormat, instant: Date) => {
  const parts = formatter.formatToParts(instant);

  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((value) => value.type === type)?.value ?? "";

  return `${part("year").padStart(4, "0")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}`;
};

const offsetLabel = (offset: number) => {
  const seconds = Math.abs(offset) / 1000;
  const hours = String(Math.floor(seconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const remainder = seconds % 60;

  return `UTC${offset < 0 ? "-" : "+"}${hours}:${minutes}${remainder === 0 ? "" : `:${String(remainder).padStart(2, "0")}`}`;
};

export const resolveObservationTime = ({
  date,
  timeZone,
  localTime,
}: DaySelection & { localTime: string }): ObservationTimeResolution => {
  if (!companionDayParamsSchema.safeParse({ date }).success) {
    return { issue: "date", kind: "invalid" };
  }

  if (!clockPattern.test(localTime)) {
    return { issue: "time", kind: "invalid" };
  }

  let formatter: Intl.DateTimeFormat;

  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      calendar: "gregory",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
      minute: "2-digit",
      month: "2-digit",
      numberingSystem: "latn",
      second: "2-digit",
      timeZone,
      year: "numeric",
    });
  } catch {
    return { issue: "time-zone", kind: "invalid" };
  }

  const target = `${date}T${localTime}:00`;
  const wallMilliseconds = Date.parse(`${target}.000Z`);
  const offsets = new Set<number>();

  for (let halfHour = -72; halfHour <= 72; halfHour += 1) {
    const milliseconds = wallMilliseconds + halfHour * 30 * 60 * 1000;
    const local = wallClock(formatter, new Date(milliseconds));
    offsets.add(Date.parse(`${local}.000Z`) - milliseconds);
  }

  const choices: ObservationTimeChoice[] = [];

  for (const offset of offsets) {
    const instant = new Date(wallMilliseconds - offset);

    if (wallClock(formatter, instant) !== target) {
      continue;
    }

    const choice = {
      observedAt: instant.toISOString(),
      offset: offsetLabel(offset),
    };

    const later = choices.findIndex(
      ({ observedAt }) => observedAt.localeCompare(choice.observedAt) > 0
    );

    choices.splice(later === -1 ? choices.length : later, 0, choice);
  }

  const [first, second, ...rest] = choices;

  if (first === undefined) {
    return { kind: "gap" };
  }

  if (second === undefined) {
    return { choice: first, kind: "unique" };
  }

  return { choices: [first, second, ...rest], kind: "ambiguous" };
};
