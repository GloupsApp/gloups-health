import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import { dual } from 'effect/Function';
import * as Num from 'effect/Number';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import { nonNegative, positive, nonNegativeInt, positiveInt, list, withDefault } from './schema';
import { ACTIVITY_MULTIPLIER, activityLevelSchema, goalSchema, type ActivityLevel, type Goal } from './nutrition';
import { mealTypeSchema, type MealType } from './meal';

/** A kilo of body weight, in calories. */
const KCAL_PER_KG = 7700;
/** Mifflin-St Jeor's weight term: a kilo less spends 10 kcal a day less at rest. */
const RESTING_KCAL_PER_KG = 10;
/** Past this, a date is a guess about a different life. */
const MAX_PROJECTION_DAYS = 104 * 7;
/** Readings closer together than this say more about water than about a slope. */
const MIN_TREND_SPAN_DAYS = 7;

export const dayPointSchema = Schema.Struct({
  date: Schema.String,
  consumedKcal: nonNegativeInt,
  budgetKcal: nonNegativeInt,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: withDefault(nonNegative, 0),
  logged: Schema.Boolean,
  /** Written through to the end, see isCompleteDay: only such days speak for an average. */
  complete: withDefault(Schema.Boolean, true),
  /** What the watch added to that day's objective past the usual day. */
  movedBonusKcal: withDefault(nonNegativeInt, 0),
});

export const weightPointSchema = Schema.Struct({
  date: Schema.String,
  kg: positive,
  smoothedKg: positive,
});

/** Why no date is given, so the top of the screen can say something true instead. */
export const noProjectionSchema = Schema.Literals(['maintain', 'reached', 'few_weights', 'plateau', 'wrong_way', 'too_far']);

export const recapStrengthSchema = Schema.Literals(['protein_best', 'all_logged', 'on_target', 'better_trend']);
export const recapSuggestionSchema = Schema.Literals(['hunger_snack', 'hunger_protein', 'hunger', 'gaps', 'over_budget']);

/** The last full week, Monday to Sunday, read for the Monday recap. */
export const weekRecapSchema = Schema.Struct({
  /** Its Monday, YYYY-MM-DD. */
  weekOf: Schema.String,
  completeDays: nonNegativeInt,
  loggedDays: nonNegativeInt,
  /** The trend at the end of the week against the end of the one before; null without readings. */
  trendDeltaKg: Schema.NullOr(Schema.Finite),
  averageKcal: Schema.Int,
  budgetKcal: Schema.Int,
  hungryEvenings: nonNegativeInt,
  strength: Schema.NullOr(recapStrengthSchema),
  suggestion: Schema.NullOr(recapSuggestionSchema),
  /** The moment that went furthest past its share, for over_budget. */
  suggestionMoment: Schema.NullOr(mealTypeSchema),
  /** The three weeks before, most recent first. */
  previous: Schema.Finite.pipe(Schema.NullOr, list),
});

export const progressSchema = Schema.Struct({
  goal: goalSchema,
  /** The day the account was made, local: the journey starts there, whatever Health knew before. */
  startedOn: Schema.String,
  activityLevel: activityLevelSchema,
  /** Every day's last reading, oldest first, with the smoothed trend. */
  weights: list(weightPointSchema),
  /** The scale's last word, which swings a kilo a day on water alone. */
  latestKg: Schema.NullOr(Schema.Finite),
  /** Over the last four weeks. `rateErrorKg` is the slope's standard error, per week. */
  trend: Schema.NullOr(Schema.Struct({ kg: Schema.Finite, ratePerWeekKg: Schema.Finite, rateErrorKg: Schema.Finite })),
  /** Null in maintenance: there is no road to draw. */
  target: Schema.NullOr(Schema.Struct({ kg: Schema.Finite, startKg: Schema.Finite, startDate: Schema.String })),
  projection: Schema.NullOr(Schema.Struct({ onDate: Schema.String, earliest: Schema.String, latest: Schema.NullOr(Schema.String) })),
  noProjection: Schema.NullOr(noProjectionSchema),
  /** Readings still missing before a trend can be drawn. */
  weighInsMissing: nonNegativeInt,
  milestones: list(Schema.Struct({ kg: Schema.Finite, reachedOn: Schema.NullOr(Schema.String) })),
  /** Days logged over the last fourteen, today included. */
  consistency: Schema.Struct({ logged: nonNegativeInt, of: positiveInt }),
  /**
   * What the budget assumes the body spends against what was eaten, on the
   * complete days of the last four weeks. `observedKgPerWeek` is null while
   * the window is too thin to check the arithmetic against the scale.
   */
  balance: Schema.NullOr(Schema.Struct({
      spentKcal: Schema.Int,
      eatenKcal: Schema.Int,
      expectedKgPerWeek: Schema.Finite,
      observedKgPerWeek: Schema.NullOr(Schema.Finite),
      nextReview: Schema.NullOr(Schema.String),
    })),
  /** The last fourteen evenings answered for. */
  hunger: Schema.Struct({
    answered: nonNegativeInt,
    hungry: nonNegativeInt,
    factor: Schema.NullOr(Schema.Literals(['snack', 'protein'])),
  }),
  /**
   * What the estimates get wrong, measured against the portions this person
   * put right by hand. Null until there are enough of them to mean anything.
   */
  corrections: Schema.NullOr(Schema.Struct({
      count: nonNegativeInt,
      /** Signed: the estimate over what was served, minus one. +0.18 overshoots. */
      bias: Schema.Finite,
      /** Unsigned: how far off on average, whichever way. */
      spread: nonNegative,
    })),
  /** Monday to Sunday; the days still ahead come with nothing logged. */
  week: Schema.Struct({ days: list(dayPointSchema), averageKcal: Schema.Int, budgetKcal: Schema.Int }),
  recap: Schema.NullOr(weekRecapSchema),
  /** The last thirty days, today last. */
  month: list(dayPointSchema),
});

export type DayPoint = typeof dayPointSchema.Type;
export type WeightPoint = typeof weightPointSchema.Type;
export type Progress = typeof progressSchema.Type;
export type WeekRecap = typeof weekRecapSchema.Type;
export type RecapStrength = typeof recapStrengthSchema.Type;
export type RecapSuggestion = typeof recapSuggestionSchema.Type;

export interface WeightSample {
  date: string;
  kg: number;
}

/**
 * Body weight swings by more than a kilo within a day, mostly water, so the
 * raw number lies and only the smoothed one is worth reacting to. The mean is
 * over the readings of the last `windowDays` calendar days, oldest first.
 */
export const smoothWeights: {
  (windowDays?: number): (samples: WeightSample[]) => WeightPoint[];
  (samples: WeightSample[], windowDays?: number): WeightPoint[];
} = dual(
  (args) => Arr.isArray(args[0]),
  (samples: WeightSample[], windowDays = 7): WeightPoint[] => {
    let from = 0;
    let total = 0;
    return Arr.map(samples, (sample, index) => {
      const day = dayNumber(sample.date);
      total += sample.kg;
      while (dayNumber(samples[from].date) <= day - windowDays) {
        total -= samples[from].kg;
        from += 1;
      }
      const mean = total / (index - from + 1);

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
  samples: WeightSample[],
): { ratePerWeekKg: number; kg: number; rateErrorKg: number } | null {
  if (samples.length < 3) return null;

  const xs = Arr.map(samples, (sample) => dayNumber(sample.date) - dayNumber(samples[0].date));
  const n = xs.length;
  if (xs[n - 1] < MIN_TREND_SPAN_DAYS) return null;
  const meanX = Num.sumAll(xs) / n;
  const meanY = Num.sumAll(Arr.map(samples, (sample) => sample.kg)) / n;

  let top = 0;
  let bottom = 0;
  for (const [index, x] of xs.entries()) {
    top += (x - meanX) * (samples[index].kg - meanY);
    bottom += (x - meanX) ** 2;
  }
  if (bottom === 0) return null;

  const slopePerDay = top / bottom;
  let residuals = 0;
  for (const [index, x] of xs.entries()) {
    residuals += (samples[index].kg - (meanY + slopePerDay * (x - meanX))) ** 2;
  }
  const errorPerDay = Math.sqrt(residuals / (n - 2) / bottom);

  return {
    ratePerWeekKg: Num.round(slopePerDay * 7, 2),
    kg: meanY + slopePerDay * (xs[n - 1] - meanX),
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
    from: Date,
  ): (latestKg: number) => { kg: number; onDate: string } | null;
  (
    latestKg: number,
    ratePerWeekKg: number,
    targetKg: number,
    activityLevel: ActivityLevel,
    from: Date,
  ): { kg: number; onDate: string } | null;
} = dual(5, (
  latestKg: number,
  ratePerWeekKg: number,
  targetKg: number,
  activityLevel: ActivityLevel,
  from: Date,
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

  const onDate = DateTime.makeUnsafe(from.getTime() + days * 24 * 60 * 60 * 1000);
  return { kg: targetKg, onDate: DateTime.formatIsoDateUtc(onDate) };
});

/** A day logged under this share of its objective was left half written, not eaten light. */
export const COMPLETE_DAY_SHARE = 0.5;

/** The meals a day is expected to hold; a snack is never missed. */
const MAIN_MOMENTS: MealType[] = ['breakfast', 'lunch', 'dinner'];

/**
 * Whether a day was written through to the end: half its objective or more,
 * or every meal the person usually takes either noted or said to be skipped.
 * A fast is a meal not eaten, not a meal left unwritten.
 */
export function isCompleteDay(input: {
  consumedKcal: number;
  budgetKcal: number;
  /** The moments noted that day, eaten or said to be skipped. */
  covered: MealType[];
  /** The moments the person usually goes without. */
  skipped: MealType[];
}): boolean {
  if (input.budgetKcal > 0 && input.consumedKcal >= input.budgetKcal * COMPLETE_DAY_SHARE) return true;
  const expected = Arr.filter(MAIN_MOMENTS, (moment) => !input.skipped.includes(moment));
  return input.covered.length > 0 && Arr.every(expected, (moment) => input.covered.includes(moment));
}

/** Days with nothing logged are gaps, not zero-calorie days, and so are days left half written. */
export function averageOfLogged(days: DayPoint[]): number {
  const logged = Arr.filter(days, (day) => day.logged && day.complete);
  if (logged.length === 0) return 0;

  return Math.round(Num.sumAll(Arr.map(logged, (day) => day.consumedKcal)) / logged.length);
}

function dayNumber(date: string): number {
  return Math.floor(Date.parse(`${date}T00:00:00.000Z`) / (24 * 60 * 60 * 1000));
}

/**
 * The date as a range: the trend's own uncertainty, one standard error either
 * way, gives the earliest and the latest. A slow side that never arrives
 * leaves `latest` open rather than inventing a far date.
 */
export function projectRange(input: {
  kg: number;
  ratePerWeekKg: number;
  rateErrorKg: number;
  targetKg: number;
  activityLevel: ActivityLevel;
  from: Date;
}): { onDate: string; earliest: string; latest: string | null } | null {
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
  (startKg: number, targetKg: number): (points: WeightPoint[]) => { kg: number; reachedOn: string | null }[];
  (points: WeightPoint[], startKg: number, targetKg: number): { kg: number; reachedOn: string | null }[];
} = dual(3, (
  points: WeightPoint[],
  startKg: number,
  targetKg: number,
): { kg: number; reachedOn: string | null }[] => {
  const down = targetKg < startKg;
  const step = down ? -MILESTONE_KG : MILESTONE_KG;
  const first = down
    ? Math.ceil(startKg / MILESTONE_KG - 1) * MILESTONE_KG
    : Math.floor(startKg / MILESTONE_KG + 1) * MILESTONE_KG;

  const found: { kg: number; reachedOn: string | null }[] = [];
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
  evenings: { hungry: boolean; snack: boolean; protein: boolean }[],
): 'snack' | 'protein' | null {
  let best: { factor: 'snack' | 'protein'; gap: number } | null = null;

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
  goal: Goal;
  completeDays: number;
  loggedDays: number;
  averageKcal: number;
  budgetKcal: number;
  /** Over the complete days. */
  proteinG: number;
  /** The same for the three weeks before, null where a week had no complete day. */
  previousProteinG: (number | null)[];
  trendDeltaKg: number | null;
  previousTrendDeltaKg: number | null;
  hungryEvenings: number;
  hungerFactor: 'snack' | 'protein' | null;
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
