export type SleepStage =
  | "in_bed"
  | "awake"
  | "asleep"
  | "core"
  | "deep"
  | "rem"
  | "unknown";

interface HealthSource {
  readonly id: string;
  readonly name: string;
  readonly productType: string | null;
}

export interface SleepSample {
  readonly id: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly source: HealthSource;
  readonly stage: SleepStage;
  readonly recordedAt: string | null;
  readonly timeZone: string | null;
}

interface SleepNight {
  readonly asleepSeconds: number | null;
  readonly date: string;
  readonly inBedSeconds: number | null;
  readonly source: HealthSource;
  readonly timeZone: string;
}

export interface SleepSnapshot {
  readonly lastImportedAt: string | null;
  readonly samples: readonly SleepSample[];
}

export type SleepView =
  | { readonly state: "storage_required" }
  | {
      readonly lastImportedAt: string | null;
      readonly night: SleepNight | null;
      readonly settingsRevision: number;
      readonly state: "ready";
    };

export const sleepWindowMs = 7 * 24 * 60 * 60 * 1000;

const nightDate = (
  sample: SleepSample,
  formatter: Intl.DateTimeFormat
): string => {
  const parts = formatter.formatToParts(
    new Date(Date.parse(sample.endsAt) - 1)
  );

  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value;

  const date = `${part("year")}-${part("month")}-${part("day")}`;

  if (Number(part("hour")) < 12) {
    return date;
  }

  const tomorrow = new Date(`${date}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

  return tomorrow.toISOString().slice(0, 10);
};

const duration = (samples: SleepSample[]): number | null => {
  if (samples.length === 0) {
    return null;
  }

  const intervals = samples
    .map((sample) => ({
      end: Date.parse(sample.endsAt),
      start: Date.parse(sample.startsAt),
    }))
    .toSorted((left, right) => left.start - right.start);

  let end = Number.NEGATIVE_INFINITY;
  let total = 0;

  for (const interval of intervals) {
    total += Math.max(0, interval.end - Math.max(interval.start, end));
    end = Math.max(end, interval.end);
  }

  return total / 1000;
};

const isAsleep = ({ stage }: SleepSample) =>
  stage === "asleep" || stage === "core" || stage === "deep" || stage === "rem";

export const summarizeSleep = (
  samples: readonly SleepSample[],
  fallbackTimeZone: string
): SleepNight | null => {
  const newestFirst = samples.toSorted(
    (left, right) =>
      Date.parse(right.endsAt) - Date.parse(left.endsAt) ||
      left.id.localeCompare(right.id)
  );

  const latest = newestFirst.find(
    (sample) => isAsleep(sample) || sample.stage === "in_bed"
  );

  if (latest === undefined) {
    return null;
  }

  const timeZone = latest.timeZone ?? fallbackTimeZone;

  const formatter = new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
    month: "2-digit",
    timeZone,
    year: "numeric",
  });

  const date = nightDate(latest, formatter);
  const bySource = new Map<string, SleepSample[]>();

  for (const sample of newestFirst) {
    if (nightDate(sample, formatter) === date) {
      const key = JSON.stringify([sample.source.id, sample.source.productType]);
      const records = bySource.get(key);

      if (records === undefined) {
        bySource.set(key, [sample]);
      } else {
        records.push(sample);
      }
    }
  }

  const nights = [...bySource].flatMap(([key, records]) => {
    const [first] = records;
    const source = first?.source;
    const asleepSeconds = duration(records.filter(isAsleep));

    const inBedSeconds = duration(
      records.filter((record) => record.stage === "in_bed")
    );

    return source === undefined ||
      (asleepSeconds === null && inBedSeconds === null)
      ? []
      : [{ asleepSeconds, date, inBedSeconds, key, source, timeZone }];
  });

  const [preferred] = nights.toSorted(
    (left, right) =>
      (right.asleepSeconds ?? -1) - (left.asleepSeconds ?? -1) ||
      (right.inBedSeconds ?? -1) - (left.inBedSeconds ?? -1) ||
      left.key.localeCompare(right.key)
  );

  if (preferred === undefined) {
    return null;
  }

  const { key: _key, ...night } = preferred;

  return night;
};
