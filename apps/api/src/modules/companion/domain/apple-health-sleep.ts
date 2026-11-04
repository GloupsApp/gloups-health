import type {
  HealthObservation,
  HealthSource,
} from "@companion/domain/apple-health-observation";

export type SleepStage =
  | "in_bed"
  | "awake"
  | "asleep"
  | "core"
  | "deep"
  | "rem"
  | "unknown";

export interface SleepSample extends HealthObservation {
  readonly stage: SleepStage;
}

export interface SleepNight {
  readonly asleepSeconds: number | null;
  readonly date: string;
  readonly inBedSeconds: number | null;
  readonly source: HealthSource;
  readonly timeZone: string;
}

export interface SleepSnapshot {
  readonly lastImportedAt: string | null;
  readonly sourceRevision: string | null;
  readonly samples: readonly SleepSample[];
}

export type SleepView =
  | { readonly state: "storage_required" }
  | {
      readonly lastImportedAt: string | null;
      readonly sourceRevision: string | null;
      readonly night: SleepNight | null;
      readonly settingsRevision: number;
      readonly state: "ready";
    };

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

const sleepSourceKey = (source: HealthSource) =>
  JSON.stringify([source.id, source.productType]);

const formatterFor = (timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
    month: "2-digit",
    timeZone,
    year: "numeric",
  });

const newestFirst = (samples: readonly SleepSample[]) =>
  samples.toSorted(
    (left, right) =>
      Date.parse(right.endsAt) - Date.parse(left.endsAt) ||
      left.id.localeCompare(right.id)
  );

const isMeasured = (sample: SleepSample) =>
  isAsleep(sample) || sample.stage === "in_bed";

const selectNight = (
  samples: readonly SleepSample[],
  date: string,
  timeZone: string
): SleepNight | null => {
  const bySource = new Map<string, SleepSample[]>();

  for (const sample of samples) {
    const key = sleepSourceKey(sample.source);
    const records = bySource.get(key);

    if (records === undefined) {
      bySource.set(key, [sample]);
    } else {
      records.push(sample);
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

export const summarizeSleep = (
  samples: readonly SleepSample[],
  fallbackTimeZone: string
): SleepNight | null => {
  const ordered = newestFirst(samples);
  const anchor = ordered.find(isMeasured);

  if (anchor === undefined) {
    return null;
  }

  const timeZone = anchor.timeZone ?? fallbackTimeZone;
  const formatter = formatterFor(timeZone);
  const date = nightDate(anchor, formatter);

  const night = ordered.filter(
    (sample) => nightDate(sample, formatter) === date
  );

  return selectNight(night, date, timeZone);
};

export const sleepForDate = (
  samples: readonly SleepSample[],
  date: string,
  fallbackTimeZone: string
) => {
  const formatters = new Map<string, Intl.DateTimeFormat>();

  const records = newestFirst(samples).filter((sample) => {
    const timeZone = sample.timeZone ?? fallbackTimeZone;
    const formatter = formatters.get(timeZone) ?? formatterFor(timeZone);
    formatters.set(timeZone, formatter);

    return nightDate(sample, formatter) === date;
  });

  const anchor = records.find(isMeasured);

  const night = anchor
    ? selectNight(records, date, anchor.timeZone ?? fallbackTimeZone)
    : null;

  const chosenSource = night === null ? null : sleepSourceKey(night.source);

  const evidence = records.map((sample) => ({
    contributed:
      isMeasured(sample) && sleepSourceKey(sample.source) === chosenSource,
    sample,
  }));

  const conflicting =
    new Set(
      records.filter(isMeasured).map(({ source }) => sleepSourceKey(source))
    ).size > 1;

  return { conflicting, evidence, night };
};
