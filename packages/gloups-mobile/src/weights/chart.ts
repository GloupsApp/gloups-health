// Where the weight curve puts each day and each weight, and what a finger on
// it reads. It draws nothing.
import { DAY_MS, utcDay } from "@gloups/domain/rules/calendar";
import type { Progress, WeightPoint } from "@gloups/domain/rules/progress";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { CurveProps } from "#drawings/Curve";
import type { Point } from "#drawings/curve-paths";

import { timeOf } from "./progress.ts";

/** The short views on offer, and the whole road. */
const SHORT_PERIODS = [
  { days: 14, id: "twoWeeks" },
  { days: 30, id: "month" },
  { days: 91, id: "threeMonths" },
  { days: 182, id: "sixMonths" },
  { days: 365, id: "year" },
] as const;
const WHOLE = { days: null, id: "whole" } as const;
export type Period = (typeof SHORT_PERIODS)[number] | typeof WHOLE;

/** Three short views and the whole road keep the row on one line on the narrowest phone. */
const MAX_SHORT_PERIODS = 3;
/** A road younger than this is shown whole at first, an older one from here on. */
const DEFAULT_DAYS = 91;

/** The road starts with the account: what Health knew before is not drawn. */
const roadOf = ({ startedOn, weights }: Progress): readonly WeightPoint[] =>
  Arr.filter(weights, ({ date }) => date >= startedOn);

/** One reading draws no curve. */
export const hasCurve = (progress: Progress): boolean =>
  roadOf(progress).length > 1;

/** The views worth offering: the longest few that are shorter than the road. */
export const periodsOf = (progress: Progress): readonly Period[] => {
  const span = Option.match(Arr.last(roadOf(progress)), {
    onNone: () => 0,
    onSome: ({ date }) => (timeOf(date) - timeOf(progress.startedOn)) / DAY_MS,
  });

  return [
    ...Arr.takeRight(
      Arr.filter(SHORT_PERIODS, ({ days }) => days < span),
      MAX_SHORT_PERIODS
    ),
    WHOLE,
  ];
};

interface View {
  readonly progress: Progress;
  /** Of the period the person picked. Undefined until then. */
  readonly days?: number | null | undefined;
}

/** The period of these days, or the whole road when it is not on offer. */
export const periodOf = ({ days = DEFAULT_DAYS, progress }: View): Period =>
  Arr.findFirst(periodsOf(progress), (one) => one.days === days).pipe(
    Option.getOrElse(() => WHOLE)
  );

export interface Chart {
  readonly period: Period;
  readonly from: number;
  readonly to: number;
  /** The last reading, and its time. */
  readonly last: WeightPoint;
  readonly lastAt: number;
  /** Where the dashed road ahead arrives, and how far of it is drawn. */
  readonly ahead: { readonly onAt: number; readonly until: number } | null;
  /** The readings of the period, oldest first. */
  readonly shown: Arr.NonEmptyReadonlyArray<WeightPoint>;
  readonly target: Progress["target"];
  readonly projection: Progress["projection"];
  readonly width: number;
  readonly height: number;
  readonly x: (at: number) => number;
  readonly y: (kg: number) => number;
}

/** Null with no room to draw in, or with too few readings. */
export const chartOf = ({
  height,
  width,
  ...view
}: View & {
  readonly width: number;
  readonly height: number;
}): Chart | null => {
  const { progress } = view;
  const { projection, target } = progress;
  const road = roadOf(progress);
  const period = periodOf(view);

  if (
    width === 0 ||
    !hasCurve(progress) ||
    !Arr.isReadonlyArrayNonEmpty(road)
  ) {
    return null;
  }

  const last = Arr.lastNonEmpty(road);
  const lastAt = timeOf(last.date);
  const shown = Arr.filter(
    road,
    ({ date }) =>
      period.days === null || timeOf(date) >= lastAt - period.days * DAY_MS
  );

  if (!Arr.isArrayNonEmpty(shown)) {
    return null;
  }

  const from = timeOf(shown[0].date);
  // The future gets as much room as the past at most, so the past never
  // shrinks to a stub.
  const history = Math.max(lastAt - from, 14 * DAY_MS);
  const to =
    projection === null
      ? lastAt
      : Math.min(
          timeOf(projection.latest ?? projection.onDate),
          lastAt + history
        );

  const values: Arr.NonEmptyArray<number> = [
    last.kg,
    ...Arr.flatMap(shown, ({ kg, smoothedKg }) => [kg, smoothedKg]),
    ...(projection !== null && target !== null ? [target.kg] : []),
  ];
  const low = Arr.min(values, Num.Order) - 0.3;
  const high = Arr.max(values, Num.Order) + 0.3;

  const onAt = projection === null ? 0 : timeOf(projection.onDate);
  const until = Math.min(onAt, to);

  return {
    ahead: target === null || until <= lastAt ? null : { onAt, until },
    from,
    height,
    last,
    lastAt,
    period,
    projection,
    shown,
    target,
    to,
    width,
    x: (at) => (to === from ? width / 2 : ((at - from) / (to - from)) * width),
    y: (kg) => 8 + (1 - (kg - low) / (high - low)) * (height - 16),
  };
};

/** The weight the dashed road gives a day ahead, on its way to the target. */
const predictedKg = (
  { ahead, last, lastAt, target }: Chart,
  at: number
): number =>
  ahead === null || target === null
    ? last.smoothedKg
    : last.smoothedKg +
      ((target.kg - last.smoothedKg) * (at - lastAt)) / (ahead.onAt - lastAt);

/** What is read on the curve: a reading, or a day on the road ahead. */
export const Place = Schema.Struct({
  kind: Schema.Literals(["reading", "ahead"]),
  /** Noon UTC on its day. */
  at: Schema.Finite,
});
export type Place = typeof Place.Type;

const readingAt = (at: number): Place => ({ at, kind: "reading" });
const aheadAt = (at: number, until: number): Place => ({
  at: Math.min(at, until),
  kind: "ahead",
});

/** What a finger reads at `touched`, in points from the left of the plot. */
export const placeUnder = ({
  chart,
  touched,
}: {
  readonly chart: Chart;
  readonly touched: number;
}): Place => {
  const { ahead, from, lastAt, shown, to, width, x } = chart;

  if (ahead !== null && touched > x(lastAt) + 4) {
    const at = from + (touched / width) * (to - from);
    const days = Math.max(1, Math.round((at - lastAt) / DAY_MS));

    return aheadAt(lastAt + days * DAY_MS, ahead.until);
  }

  const far = (at: number) => Math.abs(x(at) - touched);

  return readingAt(
    Arr.reduce(shown, timeOf(shown[0].date), (nearest, { date }) =>
      far(timeOf(date)) < far(nearest) ? timeOf(date) : nearest
    )
  );
};

/**
 * One step along the curve, for someone who cannot see it: from reading to
 * reading, starting at the last, then a week at a time down the road ahead.
 */
export const stepped = ({
  by,
  chart: { ahead, lastAt, shown },
  place,
}: {
  readonly chart: Chart;
  /** Null at rest. */
  readonly place: Place | null;
  readonly by: 1 | -1;
}): Place => {
  const week = 7 * DAY_MS;

  if (place?.kind === "ahead") {
    const next = place.at + by * week;

    return next <= lastAt || ahead === null
      ? readingAt(lastAt)
      : aheadAt(next, ahead.until);
  }

  const end = shown.length - 1;
  const index =
    (place === null
      ? end
      : Option.getOrElse(
          Arr.findFirstIndex(shown, ({ date }) => timeOf(date) === place.at),
          () => end
        )) + by;

  if (index > end && ahead !== null) {
    return aheadAt(lastAt + week, ahead.until);
  }

  return readingAt(
    timeOf(
      (shown[Num.clamp(index, { maximum: end, minimum: 0 })] ?? shown[0]).date
    )
  );
};

/** What a place says: the reading there, or what is projected. */
export type Told =
  | { readonly kind: "reading"; readonly reading: WeightPoint }
  | { readonly kind: "ahead"; readonly date: string; readonly kg: number };

/** Null when the reading has gone since. */
export const toldAt = ({
  chart,
  place: { at, kind },
}: {
  readonly chart: Chart;
  readonly place: Place;
}): Told | null =>
  kind === "ahead"
    ? { date: utcDay(at), kg: predictedKg(chart, at), kind }
    : Arr.findFirst(chart.shown, ({ date }) => timeOf(date) === at).pipe(
        Option.map((reading) => ({ kind, reading })),
        Option.getOrNull
      );

const markerOf = (
  { last, lastAt, x, y }: Chart,
  told: Told | null
): CurveProps["marker"] => {
  if (told === null) {
    return { kind: "rest", x: x(lastAt), y: y(last.smoothedKg) };
  }

  return told.kind === "ahead"
    ? { kind: "ahead", x: x(timeOf(told.date)), y: y(told.kg) }
    : {
        kind: "reading",
        x: x(timeOf(told.reading.date)),
        y: y(told.reading.smoothedKg),
      };
};

const goalOf = (
  { projection, target, width, x, y }: Chart,
  label: (kg: number) => string
): CurveProps["goal"] =>
  target === null || projection === null
    ? null
    : {
        earliest: x(timeOf(projection.earliest)),
        label: label(target.kg),
        // Never on the slow side: the fan stays open past the edge.
        latest:
          projection.latest === null ? width * 2 : x(timeOf(projection.latest)),
        x: x(timeOf(projection.onDate)),
        y: y(target.kg),
      };

/** The chart as `Curve` draws it. */
export const curveOf = ({
  chart,
  label,
  told = null,
}: {
  readonly chart: Chart;
  /** Writes the target on its line. */
  readonly label: (kg: number) => string;
  readonly told?: Told | null | undefined;
}): CurveProps => {
  const { height, shown, x, y } = chart;
  const place =
    (kg: (point: WeightPoint) => number) =>
    (point: WeightPoint): Point => ({
      x: x(timeOf(point.date)),
      y: y(kg(point)),
    });

  return {
    goal: goalOf(chart, label),
    height,
    marker: markerOf(chart, told),
    readings: Arr.map(
      shown,
      place(({ kg }) => kg)
    ),
    trend: Arr.map(
      shown,
      place(({ smoothedKg }) => smoothedKg)
    ),
  };
};
