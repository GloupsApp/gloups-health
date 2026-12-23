import * as Arr from 'effect/Array';
import { pipe } from 'effect/Function';
import * as Num from 'effect/Number';
import * as Option from 'effect/Option';
import * as Rec from 'effect/Record';

import { type BodyFacts, timeZoneOf } from './body.ts';
import { MIN_LOGGED_SHARE, MIN_WEIGH_INS, WINDOW_DAYS } from './budget-review.ts';
import { addDays, dayKey, mondayOf, utcDay } from './calendar.ts';
import { pastObjective } from './day.ts';
import type { JournalDay } from './journal.ts';
import type { MealType } from './meal.ts';
import { type DayObjective, KCAL_PER_KG, usualActivity } from './nutrition.ts';
import { MEAL_SHARE } from './planned.ts';
import type { PortionFix } from './portions.ts';
import { type Profile, profileBudget } from './profile.ts';
import {
  averageOfLogged,
  type DayPoint,
  type HungerFactor,
  hungerFactor,
  isCompleteDay,
  milestones,
  type NoProjection,
  type Progress,
  projectRange,
  RECAP_MIN_DAYS,
  recapStrength,
  recapSuggestion,
  smoothWeights,
  type WeekRecap,
  type WeightPoint,
  weightTrend,
} from './progress.ts';

const DEFAULT_BUDGET_KCAL = 2000;
/** The current week, the recap's week and the three it is compared to. */
export const REPORT_LOOKBACK_DAYS = 42;
/** The window the regularity and the evenings are read over. */
const RECENT_DAYS = 14;
const MONTH_DAYS = 30;
/** Under this, a trend is a plateau rather than a direction. */
const PLATEAU_KG_PER_WEEK = 0.1;
/** Fewer complete days than this and the arithmetic says nothing. */
const MIN_BALANCE_DAYS = 7;
/** Protein at this share of its target counts as met, for the hunger factor. */
const PROTEIN_MET_SHARE = 0.9;
const TREND_POINTS_NEEDED = 3;
/** Ten corrections is where a pattern starts to show through the noise. */
const MIN_CORRECTIONS = 10;

export interface JournalInput {
  /** The days the report reads, in any order; what it does not find counts as not logged. */
  readonly days: readonly JournalDay[];
  readonly body: BodyFacts;
  readonly now: number;
}

/** The days alone, ending today, for the coach, which asks for any window up to three months. */
export function progressDays(input: JournalInput & { readonly count: number }): DayPoint[] {
  const read = readJournal(input);
  return Arr.map(lastDays(read.today, input.count), read.point);
}

/** The progress page, over the last REPORT_LOOKBACK_DAYS. */
export function progressReport(
  input: JournalInput & { readonly portionFixes: readonly Pick<PortionFix, 'saidQuantity' | 'realQuantity'>[] },
): Progress {
  const { body, now } = input;
  const { profile } = body;
  const read = readJournal(input);
  const { today, startedOn, timeZone, point } = read;
  const goal = profile?.goal ?? 'maintain';
  const activityLevel = profile?.activityLevel ?? 'moderate';

  // One reading per day, the last of the day, so a curious morning does not count twice.
  const daily = new Map<string, number>();
  for (const reading of [...body.weighIns].sort((left, right) => left.at - right.at)) {
    daily.set(dayKey(reading.at, timeZone), reading.kg);
  }
  const samples = Arr.map([...daily.entries()], ([date, kg]) => ({ date, kg }));
  const smoothed = smoothWeights(samples);
  const windowFrom = addDays(today, -(WINDOW_DAYS - 1));
  const windowSamples = Arr.filter(samples, (sample) => sample.date >= windowFrom);
  const trend = weightTrend(windowSamples);

  const month = Arr.map(lastDays(today, MONTH_DAYS), point);
  const recentFrom = addDays(today, -(RECENT_DAYS - 1));
  const recentEvenings = Arr.filter(input.days, (day) => day.hunger !== null && day.date >= recentFrom);
  const proteinTarget =
    profile === null
      ? 0
      : profileBudget({
          profile,
          usualMovingKcal: usualActivity(body.activity, today).usualKcal,
          adjustKcal: body.adjustKcal,
          now,
        }).proteinG;
  const factor = hungerFactor(
    Arr.map(recentEvenings, (day) => ({
      hungry: day.hunger !== 'ok',
      snack: Arr.some(day.meals, (meal) => meal.mealType === 'snack'),
      protein: proteinTarget > 0 && point(day.date).proteinG >= proteinTarget * PROTEIN_MET_SHARE,
    })),
  );

  const target = profile === null || goal === 'maintain' ? null : targetWeight(profile);
  // The road starts at the first reading since the install; Health's older history is not part of it.
  const sinceStart = Arr.filter(smoothed, (reading) => reading.date >= startedOn);
  const first = sinceStart[0] ?? smoothed.at(-1);

  const monday = mondayOf(today);
  const week = Arr.map(weekFrom(monday), point);
  const soFar = Arr.filter(week, (day) => day.date <= today);
  // Today is still being eaten: counted whole, it would pull the average down.
  const counted = Arr.filter(soFar, (day) => day.date !== today && day.logged && day.complete);
  const latest = samples.at(-1);

  return {
    goal,
    startedOn,
    activityLevel,
    weights: smoothed,
    latestKg: latest === undefined ? null : Num.round(latest.kg, 1),
    trend: trend === null ? null : { ...trend, kg: Num.round(trend.kg, 1) },
    target:
      target === null || first === undefined
        ? null
        : { kg: target, startKg: Num.round(first.kg, 1), startDate: first.date },
    ...projectionFor({ goal, target, trend, windowCount: windowSamples.length, activityLevel, now }),
    milestones: target === null || first === undefined ? [] : milestones(sinceStart, first.kg, target),
    consistency: {
      logged: Arr.filter(month.slice(-RECENT_DAYS), (day) => day.logged).length,
      of: RECENT_DAYS,
    },
    balance: profile === null ? null : balance(input, read, month, trend),
    hunger: {
      answered: recentEvenings.length,
      hungry: Arr.filter(recentEvenings, (day) => day.hunger !== 'ok').length,
      factor,
    },
    corrections: correctionStats(input.portionFixes),
    week: {
      days: week,
      averageKcal: averageOfLogged(counted),
      // Read against the same days as the average; with none yet, the line still needs a height.
      budgetKcal: Math.round(mean(Arr.map(counted.length > 0 ? counted : soFar, (day) => day.budgetKcal))),
    },
    recap: recap({ read, days: input.days, monday, smoothed, goal, factor }),
    month,
  };
}

type Read = ReturnType<typeof readJournal>;

/** Each day as the charts read it, worked out once however many of them ask. */
function readJournal({ days, body, now }: JournalInput) {
  const { profile } = body;
  const timeZone = timeZoneOf(body);
  const today = dayKey(now, timeZone);
  const byDate = new Map(Arr.map(days, (day) => [day.date, day] as const));

  const objectives = new Map<string, DayObjective | null>();
  const objectiveFor = (date: string): DayObjective | null => {
    const known = objectives.get(date);
    if (known !== undefined) return known;
    const objective = profile === null ? null : pastObjective({ body, profile, date, now });
    objectives.set(date, objective);
    return objective;
  };

  const points = new Map<string, DayPoint>();
  const point = (date: string): DayPoint => {
    const known = points.get(date);
    if (known !== undefined) return known;

    const day = byDate.get(date);
    const meals = day?.meals ?? [];
    const sum = (pick: (meal: (typeof meals)[number]) => number) => Num.sumAll(Arr.map(meals, pick));
    const objective = objectiveFor(date);
    const consumedKcal = sum((meal) => meal.totalKcal);
    const budgetKcal = objective === null ? DEFAULT_BUDGET_KCAL : objective.baseKcal + objective.activeKcal;
    const made: DayPoint = {
      date,
      consumedKcal,
      budgetKcal,
      proteinG: Math.round(sum((meal) => meal.proteinG)),
      carbG: Math.round(sum((meal) => meal.carbG)),
      fatG: Math.round(sum((meal) => meal.fatG)),
      fiberG: Math.round(sum((meal) => meal.fiberG)),
      logged: meals.length > 0,
      complete: isCompleteDay({
        consumedKcal,
        budgetKcal,
        covered: [...Arr.map(meals, (meal) => meal.mealType), ...(day?.fasted ?? [])],
        skipped: profile?.skippedMoments ?? [],
      }),
      movedBonusKcal:
        objective?.source === 'measured' ? Math.max(0, objective.movingKcal - objective.usualMovingKcal) : 0,
    };
    points.set(date, made);
    return made;
  };

  /** What one moment brought that day. */
  const eatenAt = (date: string, moment: MealType) =>
    pipe(
      byDate.get(date)?.meals ?? [],
      Arr.filter((meal) => meal.mealType === moment),
      Arr.map((meal) => meal.totalKcal),
      Num.sumAll,
    );

  return {
    timeZone,
    today,
    startedOn: profile === null ? today : dayKey(body.startedAt, timeZone),
    objectiveFor,
    point,
    eatenAt,
  };
}

/** The date, or why there is none, in the order the top of the screen tells it. */
function projectionFor(input: {
  readonly goal: Progress['goal'];
  readonly target: number | null;
  readonly trend: Progress['trend'];
  readonly windowCount: number;
  readonly activityLevel: Progress['activityLevel'];
  readonly now: number;
}): Pick<Progress, 'projection' | 'noProjection' | 'weighInsMissing'> {
  const { goal, target, trend } = input;
  const none = (noProjection: NoProjection, weighInsMissing = 0) => ({
    projection: null,
    noProjection,
    weighInsMissing,
  });

  if (goal === 'maintain' || target === null) return none('maintain');
  if (trend === null) return none('few_weights', Math.max(1, TREND_POINTS_NEEDED - input.windowCount));
  const heading = target - trend.kg;
  if (Math.sign(heading) !== (goal === 'gain' ? 1 : -1)) return none('reached');
  if (Math.abs(trend.ratePerWeekKg) < PLATEAU_KG_PER_WEEK) return none('plateau');
  if (Math.sign(trend.ratePerWeekKg) !== Math.sign(heading)) return none('wrong_way');

  const projection = projectRange({
    ...trend,
    targetKg: target,
    activityLevel: input.activityLevel,
    from: input.now,
  });
  return projection === null ? none('too_far') : { projection, noProjection: null, weighInsMissing: 0 };
}

/**
 * What the budget assumes the body spends, against what was eaten, on the
 * complete days of the review's window. The scale is only asked to agree
 * when the window is as thick as the review itself would need.
 */
function balance(
  { body }: JournalInput,
  read: Read,
  month: readonly DayPoint[],
  trend: Progress['trend'],
): Progress['balance'] {
  const window = Arr.filter(month.slice(-WINDOW_DAYS - 1, -1), (day) => day.complete && day.logged);
  if (window.length < MIN_BALANCE_DAYS) return null;

  const eatenKcal = Math.round(mean(Arr.map(window, (day) => day.consumedKcal)));
  const spentKcal = Math.round(
    mean(
      Arr.map(window, (day) => {
        const objective = read.objectiveFor(day.date);
        return objective === null ? 0 : objective.restingKcal + objective.movingKcal;
      }),
    ),
  );
  const windowFrom = addDays(read.today, -WINDOW_DAYS);
  const weighIns = Arr.filter(body.weighIns, (reading) => dayKey(reading.at, read.timeZone) >= windowFrom).length;
  const thick = window.length >= WINDOW_DAYS * MIN_LOGGED_SHARE && weighIns >= MIN_WEIGH_INS;

  return {
    spentKcal,
    eatenKcal,
    expectedKgPerWeek: Num.round(((eatenKcal - spentKcal) * 7) / KCAL_PER_KG, 2),
    observedKgPerWeek: thick && trend !== null ? trend.ratePerWeekKg : null,
    nextReview: body.reviewAfter === null ? null : utcDay(body.reviewAfter),
  };
}

/** Last week, Monday to Sunday, read against the three before it. */
function recap(input: {
  readonly read: Read;
  readonly days: readonly JournalDay[];
  readonly monday: string;
  readonly smoothed: readonly WeightPoint[];
  readonly goal: Progress['goal'];
  readonly factor: HungerFactor | null;
}): WeekRecap | null {
  const { read, monday, smoothed, goal, factor } = input;
  const weekOf = (weeksBack: number) => Arr.map(weekFrom(addDays(monday, -7 * weeksBack)), read.point);
  const last = weekOf(1);
  const loggedDays = Arr.filter(last, (day) => day.logged).length;
  if (loggedDays === 0) return null;

  const isWhole = (day: DayPoint) => day.logged && day.complete;
  const complete = Arr.filter(last, isWhole);
  const proteinOf = (days: readonly DayPoint[]) => {
    const counted = Arr.filter(days, isWhole);
    return counted.length === 0 ? null : mean(Arr.map(counted, (day) => day.proteinG));
  };
  // The trend on the last reading at or before a day.
  const trendOn = (date: string) => Arr.filter(smoothed, (point) => point.date <= date).at(-1)?.smoothedKg ?? null;
  const deltaOf = (weeksBack: number) => {
    const end = trendOn(addDays(monday, -1 - 7 * (weeksBack - 1)));
    const start = trendOn(addDays(monday, -1 - 7 * weeksBack));
    return end === null || start === null ? null : Num.round(end - start, 1);
  };

  const start = addDays(monday, -7);
  const averageKcal = averageOfLogged(last);
  const budgetKcal = Math.round(mean(Arr.map(last, (day) => day.budgetKcal)));
  const facts = {
    goal,
    completeDays: complete.length,
    loggedDays,
    averageKcal,
    budgetKcal,
    proteinG: proteinOf(last) ?? 0,
    previousProteinG: Arr.map([2, 3, 4], (weeksBack) => proteinOf(weekOf(weeksBack))),
    trendDeltaKg: deltaOf(1),
    previousTrendDeltaKg: deltaOf(2),
    hungryEvenings: Arr.filter(
      input.days,
      (day) => day.hunger !== null && day.hunger !== 'ok' && day.date >= start && day.date < monday,
    ).length,
    hungerFactor: factor,
  };
  const readable = complete.length >= RECAP_MIN_DAYS;
  const suggestion = readable ? recapSuggestion(facts) : null;

  return {
    weekOf: start,
    completeDays: complete.length,
    loggedDays,
    trendDeltaKg: facts.trendDeltaKg,
    averageKcal,
    budgetKcal,
    hungryEvenings: facts.hungryEvenings,
    strength: readable ? recapStrength(facts) : null,
    suggestion,
    suggestionMoment: suggestion === 'over_budget' ? heaviestMoment(read, complete, budgetKcal) : null,
    previous: Arr.map([2, 3, 4], deltaOf),
  };
}

/** The moment that went furthest past its share of the budget, over the complete days. */
function heaviestMoment(read: Read, days: readonly DayPoint[], budgetKcal: number): MealType | null {
  let heaviest: { readonly moment: MealType; readonly over: number } | null = null;
  for (const moment of Rec.keys(MEAL_SHARE)) {
    const eaten = mean(Arr.map(days, (day) => read.eatenAt(day.date, moment)));
    const over = eaten / (budgetKcal * MEAL_SHARE[moment]);
    if (heaviest === null || over > heaviest.over) heaviest = { moment, over };
  }
  return heaviest?.moment ?? null;
}

function correctionStats(
  fixes: readonly Pick<PortionFix, 'saidQuantity' | 'realQuantity'>[],
): Progress['corrections'] {
  const ratios = pipe(
    fixes,
    // A food taken out says nothing about how much of it is served.
    Arr.filter((fix) => fix.realQuantity > 0),
    Arr.map((fix) => fix.saidQuantity / fix.realQuantity - 1),
    // A fix nobody could have meant says nothing about the model.
    Arr.filter((ratio) => ratio > -0.8 && ratio < 4),
  );
  if (ratios.length < MIN_CORRECTIONS) return null;

  return {
    count: ratios.length,
    bias: Num.round(mean(ratios), 2),
    spread: Num.round(mean(Arr.map(ratios, Math.abs)), 2),
  };
}

/**
 * The target the person set. Without one, aim two kilos along the way the goal
 * points, which is enough to draw a curve that means something.
 */
function targetWeight(profile: Profile): number | null {
  if (profile.targetWeightKg !== null) return profile.targetWeightKg;
  if (profile.goal === 'lose') return profile.weightKg - 2;
  if (profile.goal === 'gain') return profile.weightKg + 2;
  return null;
}

function weekFrom(monday: string): string[] {
  return Array.from({ length: 7 }, (_, offset) => addDays(monday, offset));
}

/** This many calendar days, the last one being `today`. */
function lastDays(today: string, count: number): string[] {
  return Array.from({ length: count }, (_, offset) => addDays(today, offset - count + 1));
}

function mean(values: readonly number[]): number {
  return Option.getOrElse(Num.divide(Num.sumAll(values), values.length), () => 0);
}
