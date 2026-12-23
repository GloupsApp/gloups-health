import * as Arr from 'effect/Array';
import { dual } from 'effect/Function';
import * as Num from 'effect/Number';
import * as Option from 'effect/Option';

import { DAY_MS, daysBetween, utcDay } from './calendar.ts';
import type { MealType } from './meal.ts';
import { ACTIVITY_MULTIPLIER, type ActivityLevel, type Goal, KCAL_PER_KG } from './nutrition.ts';

/** Mifflin-St Jeor's weight term: a kilo less spends 10 kcal a day less at rest. */
const RESTING_KCAL_PER_KG = 10;
/** Past this, a date is a guess about a different life. */
const MAX_PROJECTION_DAYS = 104 * 7;
/** Readings closer together than this say more about water than about a slope. */
const MIN_TREND_SPAN_DAYS = 7;

/** One day as the charts read it. */
export interface DayPoint {
  readonly date: string;
  readonly consumedKcal: number;
  readonly budgetKcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
  readonly logged: boolean;
  /** Written through to the end, see isCompleteDay: only such days speak for an average. */
  readonly complete: boolean;
  /** What the watch added to that day's objective past the usual day. */
  readonly movedBonusKcal: number;
}

export interface WeightPoint {
  readonly date: string;
  readonly kg: number;
  readonly smoothedKg: number;
}

/** Why no date is given, so the top of the screen can say something true instead. */
export type NoProjection = 'maintain' | 'reached' | 'few_weights' | 'plateau' | 'wrong_way' | 'too_far';

export type RecapStrength = 'protein_best' | 'all_logged' | 'on_target' | 'better_trend';
export type RecapSuggestion = 'hunger_snack' | 'hunger_protein' | 'hunger' | 'gaps' | 'over_budget';

/** What the hungry evenings have in common, among the two things a day can change. */
export type HungerFactor = 'snack' | 'protein';

/** The last full week, Monday to Sunday, read for the Monday recap. */
export interface WeekRecap {
  /** Its Monday, YYYY-MM-DD. */
  readonly weekOf: string;
  readonly completeDays: number;
  readonly loggedDays: number;
  /** The trend at the end of the week against the end of the one before; null without readings. */
  readonly trendDeltaKg: number | null;
  readonly averageKcal: number;
  readonly budgetKcal: number;
  readonly hungryEvenings: number;
  readonly strength: RecapStrength | null;
  readonly suggestion: RecapSuggestion | null;
  /** The moment that went furthest past its share, for over_budget. */
  readonly suggestionMoment: MealType | null;
  /** The three weeks before, most recent first. */
  readonly previous: readonly (number | null)[];
}

export interface Projection {
  readonly onDate: string;
  readonly earliest: string;
  readonly latest: string | null;
}

export interface Milestone {
  readonly kg: number;
  readonly reachedOn: string | null;
}

export interface Progress {
  readonly goal: Goal;
  /** The day the account was made, local: the journey starts there, whatever Health knew before. */
  readonly startedOn: string;
  readonly activityLevel: ActivityLevel;
  /** Every day's last reading, oldest first, with the smoothed trend. */
  readonly weights: readonly WeightPoint[];
  /** The scale's last word, which swings a kilo a day on water alone. */
  readonly latestKg: number | null;
  /** Over the last four weeks. `rateErrorKg` is the slope's standard error, per week. */
  readonly trend: { readonly kg: number; readonly ratePerWeekKg: number; readonly rateErrorKg: number } | null;
  /** Null in maintenance: there is no road to draw. */
  readonly target: { readonly kg: number; readonly startKg: number; readonly startDate: string } | null;
  readonly projection: Projection | null;
  readonly noProjection: NoProjection | null;
  /** Readings still missing before a trend can be drawn. */
  readonly weighInsMissing: number;
  readonly milestones: readonly Milestone[];
  /** Days logged over the last fourteen, today included. */
  readonly consistency: { readonly logged: number; readonly of: number };
  /**
   * What the budget assumes the body spends against what was eaten, on the
   * complete days of the last four weeks. `observedKgPerWeek` is null while
   * the window is too thin to check the arithmetic against the scale.
   */
  readonly balance: {
    readonly spentKcal: number;
    readonly eatenKcal: number;
    readonly expectedKgPerWeek: number;
    readonly observedKgPerWeek: number | null;
    readonly nextReview: string | null;
  } | null;
  /** The last fourteen evenings answered for. */
  readonly hunger: { readonly answered: number; readonly hungry: number; readonly factor: HungerFactor | null };
  /**
   * What the estimates get wrong, measured against the portions this person
   * put right by hand. Null until there are enough of them to mean anything.
   */
  readonly corrections: {
    readonly count: number;
    /** Signed: the estimate over what was served, minus one. +0.18 overshoots. */
    readonly bias: number;
    /** Unsigned: how far off on average, whichever way. */
    readonly spread: number;
  } | null;
  /** Monday to Sunday; the days still ahead come with nothing logged. */
  readonly week: { readonly days: readonly DayPoint[]; readonly averageKcal: number; readonly budgetKcal: number };
  readonly recap: WeekRecap | null;
  /** The last thirty days, today last. */
  readonly month: readonly DayPoint[];
}

export interface WeightSample {
  readonly date: string;
  readonly kg: number;
}

/**
 * Body weight swings by more than a kilo within a day, mostly water, so the
 * raw number lies and only the smoothed one is worth reacting to. The mean is
 * over the readings of the last `windowDays` calendar days, oldest first.
 */
export const smoothWeights: {
  (windowDays?: number): (samples: readonly WeightSample[]) => WeightPoint[];
  (samples: readonly WeightSample[], windowDays?: number): WeightPoint[];
} = dual(
  (args) => Arr.isArray(args[0]),
  (samples: readonly WeightSample[], windowDays = 7): WeightPoint[] => {
    const window: WeightSample[] = [];
    let total = 0;
    return Arr.map(samples, (sample) => {
      window.push(sample);
      total += sample.kg;
      for (let first = window[0]; first !== undefined; first = window[0]) {
        if (daysBetween(first.date, sample.date) < windowDays) break;
        total -= first.kg;
        window.shift();
      }
      const mean = total / window.length;

      // Two decimals, not one: rounding to the scale's resolution here would
      // feed noise into the trend regression downstream.
      return { date: sample.date, kg: sample.kg, smoothedKg: Num.round(mean, 2) };
    });
  },
);

/**
 * Least squares over the raw readings: the regression already smooths, and
 * averaging first drags early readings forward and can flip a short trend.
 * `kg` is where the line stands on the last reading, not that reading itself,
 * and `rateErrorKg` is the slope's standard error, which a few noisy readings keep wide.
 */
export function weightTrend(
  samples: readonly WeightSample[],
): { ratePerWeekKg: number; kg: number; rateErrorKg: number } | null {
  const [first] = samples;
  if (first === undefined || samples.length < 3) return null;

  const points = Arr.map(samples, (sample) => ({ x: daysBetween(first.date, sample.date), y: sample.kg }));
  const n = points.length;
  const lastX = points.at(-1)?.x ?? 0;
  if (lastX < MIN_TREND_SPAN_DAYS) return null;
  const meanX = Num.sumAll(Arr.map(points, ({ x }) => x)) / n;
  const meanY = Num.sumAll(Arr.map(points, ({ y }) => y)) / n;

  let top = 0;
  let bottom = 0;
  for (const { x, y } of points) {
    top += (x - meanX) * (y - meanY);
    bottom += (x - meanX) ** 2;
  }
  if (bottom === 0) return null;

  const slopePerDay = top / bottom;
  const residuals = Num.sumAll(Arr.map(points, ({ x, y }) => (y - (meanY + slopePerDay * (x - meanX))) ** 2));
  const errorPerDay = Math.sqrt(residuals / (n - 2) / bottom);

  return {
    ratePerWeekKg: Num.round(slopePerDay * 7, 2),
    kg: meanY + slopePerDay * (lastX - meanX),
    rateErrorKg: Num.round(errorPerDay * 7, 2),
  };
}

/**
 * When the trend reaches the target, slowing on the way: a lighter body spends
 * less, so at unchanged meals the pace fades along an exponential whose time
 * constant is KCAL_PER_KG over what a kilo costs a day, some eighteen months
 * (Hall, Lancet 2011). A target beyond where the trend levels off is never reached.
 */
export const project: {
  (
    ratePerWeekKg: number,
    targetKg: number,
    activityLevel: ActivityLevel,
    from: number,
  ): (latestKg: number) => { kg: number; onDate: string } | null;
  (
    latestKg: number,
    ratePerWeekKg: number,
    targetKg: number,
    activityLevel: ActivityLevel,
    from: number,
  ): { kg: number; onDate: string } | null;
} = dual(5, (
  latestKg: number,
  ratePerWeekKg: number,
  targetKg: number,
  activityLevel: ActivityLevel,
  from: number,
): { kg: number; onDate: string } | null => {
  const heading = targetKg - latestKg;
  // Losing while the target is above, or gaining while it is below, never gets there.
  if (ratePerWeekKg === 0 || Math.sign(heading) !== Math.sign(ratePerWeekKg)) return null;

  const tauDays = KCAL_PER_KG / (RESTING_KCAL_PER_KG * ACTIVITY_MULTIPLIER[activityLevel]);
  // How far the trend goes before it levels off, in the direction it heads.
  const reachKg = (ratePerWeekKg / 7) * tauDays;
  const share = heading / reachKg;
  if (share >= 1) return null;

  const days = -tauDays * Math.log(1 - share);
  if (days > MAX_PROJECTION_DAYS) return null;

  return { kg: targetKg, onDate: utcDay(Math.trunc(from + days * DAY_MS)) };
});

/** A day logged under this share of its objective was left half written, not eaten light. */
export const COMPLETE_DAY_SHARE = 0.5;

/** The meals a day is expected to hold; a snack is never missed. */
const MAIN_MOMENTS: readonly MealType[] = ['breakfast', 'lunch', 'dinner'];

/**
 * Whether a day was written through to the end: half its objective or more,
 * or every meal the person usually takes either noted or said to be skipped.
 * A fast is a meal not eaten, not a meal left unwritten.
 */
export function isCompleteDay(input: {
  readonly consumedKcal: number;
  readonly budgetKcal: number;
  /** The moments noted that day, eaten or said to be skipped. */
  readonly covered: readonly MealType[];
  /** The moments the person usually goes without. */
  readonly skipped: readonly MealType[];
}): boolean {
  if (input.budgetKcal > 0 && input.consumedKcal >= input.budgetKcal * COMPLETE_DAY_SHARE) return true;
  const expected = Arr.filter(MAIN_MOMENTS, (moment) => !input.skipped.includes(moment));
  return input.covered.length > 0 && Arr.every(expected, (moment) => input.covered.includes(moment));
}

/** Days with nothing logged are gaps, not zero-calorie days, and so are days left half written. */
export function averageOfLogged(days: readonly DayPoint[]): number {
  const logged = Arr.filter(days, (day) => day.logged && day.complete);
  if (logged.length === 0) return 0;

  return Math.round(Num.sumAll(Arr.map(logged, (day) => day.consumedKcal)) / logged.length);
}

/**
 * The date as a range: the trend's own uncertainty, one standard error either
 * way, gives the earliest and the latest. A slow side that never arrives
 * leaves `latest` open rather than inventing a far date.
 */
export function projectRange(input: {
  readonly kg: number;
  readonly ratePerWeekKg: number;
  readonly rateErrorKg: number;
  readonly targetKg: number;
  readonly activityLevel: ActivityLevel;
  readonly from: number;
}): Projection | null {
  const { kg, ratePerWeekKg, rateErrorKg, targetKg, activityLevel, from } = input;
  const central = project(kg, ratePerWeekKg, targetKg, activityLevel, from);
  if (central === null) return null;

  const toward = Math.sign(targetKg - kg);
  const fast = project(kg, ratePerWeekKg + toward * rateErrorKg, targetKg, activityLevel, from);
  const slow = project(kg, ratePerWeekKg - toward * rateErrorKg, targetKg, activityLevel, from);
  return { onDate: central.onDate, earliest: fast?.onDate ?? central.onDate, latest: slow?.onDate ?? null };
}

/** A step small enough to be close, big enough to be felt. */
const MILESTONE_KG = 2;

/**
 * Every whole step between the start and the target, and the first day the
 * smoothed trend went past it. A raw reading dipping under one for a morning
 * has not reached it.
 */
export const milestones: {
  (startKg: number, targetKg: number): (points: readonly WeightPoint[]) => Milestone[];
  (points: readonly WeightPoint[], startKg: number, targetKg: number): Milestone[];
} = dual(3, (
  points: readonly WeightPoint[],
  startKg: number,
  targetKg: number,
): Milestone[] => {
  const down = targetKg < startKg;
  const step = down ? -MILESTONE_KG : MILESTONE_KG;
  const first = down
    ? Math.ceil(startKg / MILESTONE_KG - 1) * MILESTONE_KG
    : Math.floor(startKg / MILESTONE_KG + 1) * MILESTONE_KG;

  const found: Milestone[] = [];
  for (let kg = first; down ? kg > targetKg : kg < targetKg; kg += step) {
    const hit = Arr.findFirst(points, (point) => (down ? point.smoothedKg <= kg : point.smoothedKg >= kg));
    found.push({ kg, reachedOn: hit.pipe(Option.map((point) => point.date), Option.getOrNull) });
  }
  return found;
});

/** Evenings on each side before a difference is worth a sentence. */
const MIN_FACTOR_EVENINGS = 3;
/** How much more often hungry without the factor, as a share of evenings. */
const MIN_FACTOR_GAP = 0.25;

/**
 * What the hungry evenings have in common, among the two things a day can
 * change: a snack, and protein at nine tenths of its target. Read as "on the
 * days without", never as a cause.
 */
export function hungerFactor(
  evenings: readonly { readonly hungry: boolean; readonly snack: boolean; readonly protein: boolean }[],
): HungerFactor | null {
  let best: { factor: HungerFactor; gap: number } | null = null;

  for (const factor of ['snack', 'protein'] as const) {
    const withIt = Arr.filter(evenings, (evening) => evening[factor]);
    const without = Arr.filter(evenings, (evening) => !evening[factor]);
    if (withIt.length < MIN_FACTOR_EVENINGS || without.length < MIN_FACTOR_EVENINGS) continue;

    const share = (group: typeof evenings) => Arr.filter(group, (evening) => evening.hungry).length / group.length;
    const gap = share(without) - share(withIt);
    if (gap >= MIN_FACTOR_GAP && (best === null || gap > best.gap)) best = { factor, gap };
  }
  return best?.factor ?? null;
}

/** A week with fewer complete days than this is not read for a recap. */
export const RECAP_MIN_DAYS = 4;

export interface WeekFacts {
  readonly goal: Goal;
  readonly completeDays: number;
  readonly loggedDays: number;
  readonly averageKcal: number;
  readonly budgetKcal: number;
  /** Over the complete days. */
  readonly proteinG: number;
  /** The same for the three weeks before, null where a week had no complete day. */
  readonly previousProteinG: readonly (number | null)[];
  readonly trendDeltaKg: number | null;
  readonly previousTrendDeltaKg: number | null;
  readonly hungryEvenings: number;
  readonly hungerFactor: HungerFactor | null;
}

/** The first thing that went well, in this order, or nothing: no praise made up to fill a line. */
export function recapStrength(week: WeekFacts): RecapStrength | null {
  const earlier = Arr.filter(week.previousProteinG, (value): value is number => value !== null);
  if (earlier.length > 0 && Arr.every(earlier, (value) => week.proteinG > value)) return 'protein_best';
  if (week.loggedDays === 7) return 'all_logged';
  if (week.goal === 'gain' ? week.averageKcal >= week.budgetKcal : week.averageKcal <= week.budgetKcal) {
    return 'on_target';
  }
  const toward = week.goal === 'gain' ? 1 : -1;
  // Keeping a weight has no direction to get better in.
  if (
    week.goal !== 'maintain' &&
    week.trendDeltaKg !== null &&
    week.previousTrendDeltaKg !== null &&
    week.trendDeltaKg * toward > week.previousTrendDeltaKg * toward
  ) {
    return 'better_trend';
  }
  return null;
}

/** Evenings in a week from which hunger is the thing to work on. */
const HUNGRY_WEEK = 3;
/** Days not logged in a week from which the gaps are the thing to work on. */
const GAPPY_WEEK = 3;
/** How far past the budget a week has to be before a portion is worth naming. */
const OVER_BUDGET_SHARE = 1.1;

/** The first thing worth trying, in this order, or nothing: no advice made up to fill a line. */
export function recapSuggestion(week: WeekFacts): RecapSuggestion | null {
  if (week.hungryEvenings >= HUNGRY_WEEK) {
    return week.hungerFactor === 'snack' ? 'hunger_snack' : week.hungerFactor === 'protein' ? 'hunger_protein' : 'hunger';
  }
  if (7 - week.loggedDays >= GAPPY_WEEK) return 'gaps';
  if (week.goal !== 'gain' && week.averageKcal > week.budgetKcal * OVER_BUDGET_SHARE) return 'over_budget';
  return null;
}
