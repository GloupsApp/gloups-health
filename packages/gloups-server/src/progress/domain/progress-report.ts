import {
  ageFromBirthYear,
  averageOfLogged,
  isCompleteDay,
  computeBasalMetabolicRate,
  computeDailyBudget,
  computeDayObjective,
  dayKey,
  dayWindow,
  hungerFactor,
  milestones,
  projectRange,
  recapStrength,
  recapSuggestion,
  smoothWeights,
  weightTrend,
  MEAL_SHARE,
  RECAP_MIN_DAYS,
  type ActivityLevel,
  type DayObjective,
  type DayPoint,
  type MealType,
  type Goal,
  type Progress,
  type Sex,
  type WeekRecap,
  usualActivity,
} from '@gloups/contracts';
import { Array as Arr, DateTime, Number as Num, Option, pipe, Record as Rec } from 'effect';
import { dual } from 'effect/Function';
import { adjustAt, weightAt } from '../../shared/domain/body-history';
import { MIN_LOGGED_SHARE, MIN_WEIGH_INS, WINDOW_DAYS } from './budget-review';

const DEFAULT_BUDGET_KCAL = 2000;
const DAY_MS = 86_400_000;
/** The current week, the recap's week and the three it is compared to. */
const LOOKBACK_DAYS = 42;
/** The window the regularity and the evenings are read over. */
const RECENT_DAYS = 14;
const MONTH_DAYS = 30;
/** A kilo of body weight, in calories. */
const KCAL_PER_KG = 7700;
/** Under this, a trend is a plateau rather than a direction. */
const PLATEAU_KG_PER_WEEK = 0.1;
/** Fewer complete days than this and the arithmetic says nothing. */
const MIN_BALANCE_DAYS = 7;
/** Protein at this share of its target counts as met, for the hunger factor. */
const PROTEIN_MET_SHARE = 0.9;
const TREND_POINTS_NEEDED = 3;

/** Stored as a number: 0 is a quiet evening, anything above a hungry one. */
type Evening = { date: Date; level: number };

/** The lookback a full report reads. */
export const REPORT_LOOKBACK_DAYS = LOOKBACK_DAYS;

export interface ProgressProfile {
  readonly sex: string;
  readonly birthYear: number;
  readonly heightCm: number;
  readonly weightKg: number;
  readonly activityLevel: string;
  readonly goal: string;
  readonly rateKgPerWeek: number;
  readonly targetWeightKg: number | null;
  readonly timeZone: string;
  readonly skippedMoments: string[] | null;
  readonly user: {
    readonly budgetAdjustKcal: number;
    readonly reviewAfter: Date | null;
    readonly createdAt: Date;
  };
}

/** Everything a report is built from, read once. */
export interface ProgressSnapshot {
  readonly profile: ProgressProfile | undefined;
  readonly meals: {
    eatenAt: Date;
    mealType: string;
    totalKcal: number;
    proteinG: number;
    carbG: number;
    fatG: number;
    fiberG: number;
  }[];
  readonly activity: { date: Date; activeKcal: number }[];
  readonly weights: { measuredAt: Date; kg: number }[];
  readonly evenings: Evening[];
  readonly adjustments: { createdAt: Date; deltaKcal: number; undoneAt: Date | null }[];
  readonly fasts: { date: Date; mealType: string }[];
  readonly portionFixes: { saidQuantity: number; realQuantity: number }[];
}

type ProgressRead = ReturnType<typeof readSnapshot>;

function daysOf(snapshot: ProgressSnapshot, count: number, now: Date): DayPoint[] {
  const read = readSnapshot(snapshot, now);
  return Arr.map(range(count), (offset) => read.point(read.shift(read.today, offset - count + 1)));
}

/** The days alone, for the coach, which asks for any window up to three months. */
export const progressDays: {
  (count: number, now: Date): (snapshot: ProgressSnapshot) => DayPoint[];
  (snapshot: ProgressSnapshot, count: number, now: Date): DayPoint[];
} = dual(3, daysOf);

export const progressReport: {
  (now: Date): (snapshot: ProgressSnapshot) => ProgressReport;
  (snapshot: ProgressSnapshot, now: Date): ProgressReport;
} = dual(2, reportOf);

type ProgressReport = ReturnType<typeof reportOf>;

function reportOf(snapshot: ProgressSnapshot, now: Date) {
  const read = readSnapshot(snapshot, now);
  const { profile, today, startedOn, shift, point, weights, evenings } = read;
  const goal = (profile?.goal ?? 'maintain') as Goal;

  // One reading per day, the last of the day, so a curious morning does not count twice.
  const daily = new Map<string, number>();
  for (const entry of weights) daily.set(dayKey(entry.measuredAt, read.timeZone), entry.kg);
  const samples = Arr.map([...daily.entries()], ([date, kg]) => ({ date, kg }));
  const smoothed = smoothWeights(samples);
  const windowFrom = shift(today, -(WINDOW_DAYS - 1));
  const windowSamples = Arr.filter(samples, (sample) => sample.date >= windowFrom);
  const trend = weightTrend(windowSamples);

  const month = Arr.map(range(MONTH_DAYS), (offset) => point(shift(today, offset - MONTH_DAYS + 1)));
  const recent = month.slice(-RECENT_DAYS);

  // Evenings are keyed on the calendar day they were answered for.
  const recentFrom = shift(today, -(RECENT_DAYS - 1));
  const recentEvenings = Arr.filter(evenings, (evening) => isoDay(evening.date) >= recentFrom);
  const proteinTarget =
    profile === undefined
      ? 0
      : dailyProteinTarget(profile, read.usualKcal(today), profile.user.budgetAdjustKcal, now);
  const factor = hungerFactor(
    Arr.map(recentEvenings, (evening) => {
      const date = isoDay(evening.date);
      return {
        hungry: evening.level > 0,
        snack: read.moments(date).includes('snack'),
        protein: proteinTarget > 0 && point(date).proteinG >= proteinTarget * PROTEIN_MET_SHARE,
      };
    }),
  );

  const target = goal === 'maintain' || profile === undefined ? null : targetWeight(profile);
  // The road starts at the first reading since the install; Health's older history is not part of it.
  const sinceStart = Arr.findFirstIndex(smoothed, (reading) => reading.date >= startedOn);
  const first = Option.match(sinceStart, {
    onNone: () => smoothed.at(-1),
    onSome: (index) => smoothed[index],
  });
  const trajectory = projectionFor({
    goal,
    target,
    trend,
    windowCount: windowSamples.length,
    activityLevel: (profile?.activityLevel ?? 'moderate') as ActivityLevel,
    now,
  });

  const weekDay = DateTime.getPartUtc(DateTime.makeUnsafe(`${today}T12:00:00.000Z`), 'weekDay');
  const monday = shift(today, -((weekDay + 6) % 7));
  const week = Arr.map(range(7), (offset) => point(shift(monday, offset)));
  const soFar = Arr.filter(week, (day) => day.date <= today);
  // Today is still being eaten: counted whole, it would pull the average down.
  const counted = Arr.filter(soFar, (day) => day.date !== today && day.logged && day.complete);

  return {
    goal,
    startedOn,
    activityLevel: (profile?.activityLevel ?? 'moderate') as ActivityLevel,
    weights: smoothed,
    latestKg: samples.length > 0 ? round1(samples[samples.length - 1].kg) : null,
    trend:
      trend === null
        ? null
        : {
            kg: round1(trend.kg),
            ratePerWeekKg: trend.ratePerWeekKg,
            rateErrorKg: trend.rateErrorKg,
          },
    target:
      target === null || first === undefined
        ? null
        : { kg: target, startKg: round1(first.kg), startDate: first.date },
    ...trajectory,
    milestones:
      target === null || first === undefined
        ? []
        : milestones(
            Option.match(sinceStart, { onNone: () => [], onSome: (index) => smoothed.slice(index) }),
            first.kg,
            target,
          ),
    consistency: {
      logged: Arr.filter(recent, (day) => day.logged).length,
      of: RECENT_DAYS,
    },
    balance: balance(read, month, trend),
    hunger: {
      answered: recentEvenings.length,
      hungry: Arr.filter(recentEvenings, (evening) => evening.level > 0).length,
      factor,
    },
    corrections: correctionStats(snapshot.portionFixes),
    week: {
      days: week,
      averageKcal: averageOfLogged(counted),
      // Read against the same days as the average; with none yet, the line still needs a height.
      budgetKcal: Math.round(mean(Arr.map(counted.length > 0 ? counted : soFar, (day) => day.budgetKcal))),
    },
    recap: recap(read, monday, smoothed, goal, factor),
    month,
  };
}

function readSnapshot(snapshot: ProgressSnapshot, now: Date) {
  const { profile, meals, activity, weights, evenings, adjustments, fasts } = snapshot;
  const timeZone = profile?.timeZone ?? 'Europe/Paris';
  const today = dayKey(now, timeZone);
  const shift = (date: string, offset: number) =>
    DateTime.formatIsoDateUtc(DateTime.makeUnsafe(Date.parse(`${date}T00:00:00.000Z`) + offset * DAY_MS));
  const byDate = new Map(Arr.map(activity, (day) => [isoDay(day.date), day] as const));
  const readings = Arr.map(activity, (day) => ({
    date: isoDay(day.date),
    activeKcal: day.activeKcal,
  }));

  // The very same objective the day screen shows, day by day: two answers to
  // one question is how a dashed line ends up contradicting the home screen.
  const objectives = new Map<string, DayObjective | null>();
  const objectiveFor = (date: string): DayObjective | null => {
    if (profile === undefined) return null;
    const known = objectives.get(date);
    if (known !== undefined) return known;

    const measured = date > today ? null : (byDate.get(date) ?? null);
    // The body and the corrections of that day, not today's.
    const end = dayWindow(date, timeZone).end;
    const sex = profile.sex as Sex;
    const objective = computeDayObjective({
      sex,
      basalMetabolicRate: computeBasalMetabolicRate({
        sex,
        ageYears: ageFromBirthYear(profile.birthYear, now),
        heightCm: profile.heightCm,
        // Today and the days ahead read the profile, as the day screen does.
        weightKg:
          date >= today
            ? profile.weightKg
            : (weightAt(weights, end) ?? weights[0]?.kg ?? profile.weightKg),
      }),
      activityLevel: profile.activityLevel as ActivityLevel,
      goal: profile.goal as Goal,
      rateKgPerWeek: profile.rateKgPerWeek,
      adjustKcal: adjustAt(adjustments, end, profile.user.budgetAdjustKcal),
      measuredKcal: measured?.activeKcal ?? null,
      usualMovingKcal: usualActivity(readings, date).usualKcal,
    });
    objectives.set(date, objective);
    return objective;
  };
  const budgetFor = (date: string) => {
    const objective = objectiveFor(date);
    return objective === null ? DEFAULT_BUDGET_KCAL : objective.baseKcal + objective.activeKcal;
  };

  type Eaten = {
    kcal: number;
    protein: number;
    carb: number;
    fat: number;
    fiber: number;
    byMoment: Map<MealType, number>;
  };
  const consumed = new Map<string, Eaten>();
  // The meals each day holds, eaten or said to be skipped, so a fast is not read as a gap.
  const covered = new Map<string, MealType[]>();
  const cover = (key: string, mealType: string) =>
    covered.set(key, [...(covered.get(key) ?? []), mealType as MealType]);
  for (const fast of fasts) cover(isoDay(fast.date), fast.mealType);
  const eatenMoments = new Map<string, MealType[]>();

  for (const meal of meals) {
    const key = dayKey(meal.eatenAt, timeZone);
    const moment = meal.mealType as MealType;
    cover(key, meal.mealType);
    eatenMoments.set(key, [...(eatenMoments.get(key) ?? []), moment]);
    const day = consumed.get(key) ?? {
      kcal: 0,
      protein: 0,
      carb: 0,
      fat: 0,
      fiber: 0,
      byMoment: new Map(),
    };
    day.kcal += meal.totalKcal;
    day.protein += meal.proteinG;
    day.carb += meal.carbG;
    day.fat += meal.fatG;
    day.fiber += meal.fiberG;
    day.byMoment.set(moment, (day.byMoment.get(moment) ?? 0) + meal.totalKcal);
    consumed.set(key, day);
  }

  const skipped = Arr.map(profile?.skippedMoments ?? [], (moment) => moment as MealType);
  const points = new Map<string, DayPoint>();
  const point = (date: string): DayPoint => {
    const known = points.get(date);
    if (known !== undefined) return known;
    const eaten = consumed.get(date);
    const budgetKcal = budgetFor(date);
    const objective = objectiveFor(date);
    const made: DayPoint = {
      date,
      consumedKcal: eaten?.kcal ?? 0,
      budgetKcal,
      proteinG: Math.round(eaten?.protein ?? 0),
      carbG: Math.round(eaten?.carb ?? 0),
      fatG: Math.round(eaten?.fat ?? 0),
      fiberG: Math.round(eaten?.fiber ?? 0),
      logged: eaten !== undefined,
      complete: isCompleteDay({
        consumedKcal: eaten?.kcal ?? 0,
        budgetKcal,
        covered: covered.get(date) ?? [],
        skipped,
      }),
      movedBonusKcal:
        objective?.source === 'measured'
          ? Math.max(0, objective.movingKcal - objective.usualMovingKcal)
          : 0,
    };
    points.set(date, made);
    return made;
  };

  return {
    profile,
    timeZone,
    today,
    startedOn: profile === undefined ? today : dayKey(profile.user.createdAt, timeZone),
    shift,
    point,
    objectiveFor,
    weights,
    usualKcal: (date: string) => usualActivity(readings, date).usualKcal,
    evenings: evenings as Evening[],
    moments: (date: string) => eatenMoments.get(date) ?? [],
    byMoment: (date: string) => consumed.get(date)?.byMoment ?? new Map<MealType, number>(),
  };
}

/** The date, or why there is none, in the order the top of the screen tells it. */
function projectionFor(input: {
  goal: Goal;
  target: number | null;
  trend: { kg: number; ratePerWeekKg: number; rateErrorKg: number } | null;
  windowCount: number;
  activityLevel: ActivityLevel;
  now: Date;
}): Pick<Progress, 'projection' | 'noProjection' | 'weighInsMissing'> {
  const { goal, target, trend } = input;
  const none = (noProjection: Progress['noProjection'], weighInsMissing = 0) => ({
    projection: null,
    noProjection,
    weighInsMissing,
  });

  if (goal === 'maintain' || target === null) return none('maintain');
  if (trend === null) return none('few_weights', Math.max(1, TREND_POINTS_NEEDED - input.windowCount));
  const heading = target - trend.kg;
  if (Math.sign(heading) !== Math.sign(goal === 'gain' ? 1 : -1)) return none('reached');
  if (Math.abs(trend.ratePerWeekKg) < PLATEAU_KG_PER_WEEK) return none('plateau');
  if (Math.sign(trend.ratePerWeekKg) !== Math.sign(heading)) return none('wrong_way');

  const projection = projectRange({
    kg: trend.kg,
    ratePerWeekKg: trend.ratePerWeekKg,
    rateErrorKg: trend.rateErrorKg,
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
  read: ProgressRead,
  month: DayPoint[],
  trend: { ratePerWeekKg: number } | null,
): Progress['balance'] {
  if (read.profile === undefined) return null;
  const window = Arr.filter(month.slice(-WINDOW_DAYS - 1, -1), (day) => day.complete && day.logged);
  if (window.length < MIN_BALANCE_DAYS) return null;

  const eatenKcal = Math.round(mean(Arr.map(window, (day) => day.consumedKcal)));
  const spentKcal = Math.round(
    mean(
      Arr.map(window, (day) => {
        const objective = read.objectiveFor(day.date)!;
        return objective.restingKcal + objective.movingKcal;
      }),
    ),
  );
  const windowFrom = read.shift(read.today, -WINDOW_DAYS);
  const weighIns = Arr.filter(
    read.weights,
    (entry) => dayKey(entry.measuredAt, read.timeZone) >= windowFrom,
  ).length;
  const thick = window.length >= WINDOW_DAYS * MIN_LOGGED_SHARE && weighIns >= MIN_WEIGH_INS;

  return {
    spentKcal,
    eatenKcal,
    expectedKgPerWeek: Num.round(((eatenKcal - spentKcal) * 7) / KCAL_PER_KG, 2),
    observedKgPerWeek: thick && trend !== null ? trend.ratePerWeekKg : null,
    nextReview: read.profile.user.reviewAfter === null ? null : isoDay(read.profile.user.reviewAfter),
  };
}

/** Last week, Monday to Sunday, read against the three before it. */
function recap(
  read: ProgressRead,
  monday: string,
  smoothed: { date: string; smoothedKg: number }[],
  goal: Goal,
  factor: 'snack' | 'protein' | null,
): WeekRecap | null {
  const weekOf = (weeksBack: number) =>
    Arr.map(range(7), (offset) => read.point(read.shift(monday, offset - 7 * weeksBack)));
  const last = weekOf(1);
  const loggedDays = Arr.filter(last, (day) => day.logged).length;
  if (loggedDays === 0) return null;

  const complete = Arr.filter(last, (day) => day.logged && day.complete);
  const proteinOf = (days: DayPoint[]) => {
    const counted = Arr.filter(days, (day) => day.logged && day.complete);
    return counted.length === 0 ? null : mean(Arr.map(counted, (day) => day.proteinG));
  };
  // The trend on the last reading at or before a day.
  const trendOn = (date: string) =>
    Arr.filter(smoothed, (point) => point.date <= date).at(-1)?.smoothedKg ?? null;
  const deltaOf = (weeksBack: number) => {
    const end = trendOn(read.shift(monday, -1 - 7 * (weeksBack - 1)));
    const start = trendOn(read.shift(monday, -1 - 7 * weeksBack));
    return end === null || start === null ? null : round1(end - start);
  };

  const start = read.shift(monday, -7);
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
      read.evenings,
      (evening) => evening.level > 0 && isoDay(evening.date) >= start && isoDay(evening.date) < monday,
    ).length,
    hungerFactor: factor,
  };
  const suggestion = complete.length >= RECAP_MIN_DAYS ? recapSuggestion(facts) : null;

  return {
    weekOf: start,
    completeDays: complete.length,
    loggedDays,
    trendDeltaKg: facts.trendDeltaKg,
    averageKcal,
    budgetKcal,
    hungryEvenings: facts.hungryEvenings,
    strength: complete.length >= RECAP_MIN_DAYS ? recapStrength(facts) : null,
    suggestion,
    suggestionMoment: suggestion === 'over_budget' ? heaviestMoment(read, complete, budgetKcal) : null,
    previous: Arr.map([2, 3, 4], deltaOf),
  };
}

/** The moment that went furthest past its share of the budget, over the complete days. */
function heaviestMoment(
  read: ProgressRead,
  days: DayPoint[],
  budgetKcal: number,
): MealType | null {
  let heaviest: { moment: MealType; over: number } | null = null;
  for (const moment of Rec.keys(MEAL_SHARE)) {
    const eaten = mean(Arr.map(days, (day) => read.byMoment(day.date).get(moment) ?? 0));
    const over = eaten / (budgetKcal * MEAL_SHARE[moment]);
    if (heaviest === null || over > heaviest.over) heaviest = { moment, over };
  }
  return heaviest?.moment ?? null;
}

/** The profile's own figure, so the hunger factor reads the target the profile and Progrès show. */
function dailyProteinTarget(
  profile: {
    sex: string;
    birthYear: number;
    heightCm: number;
    weightKg: number;
    activityLevel: string;
    goal: string;
    rateKgPerWeek: number;
    targetWeightKg: number | null;
  },
  usualMovingKcal: number | null,
  adjustKcal: number,
  now: Date,
): number {
  return computeDailyBudget({
    body: {
      sex: profile.sex as Sex,
      ageYears: ageFromBirthYear(profile.birthYear, now),
      heightCm: profile.heightCm,
      weightKg: profile.weightKg,
    },
    activityLevel: profile.activityLevel as ActivityLevel,
    goal: profile.goal as Goal,
    rateKgPerWeek: profile.rateKgPerWeek,
    targetWeightKg: profile.targetWeightKg,
    usualMovingKcal,
    adjustKcal,
  }).proteinG;
}

/** Ten corrections is where a pattern starts to show through the noise. */
function correctionStats(fixes: ProgressSnapshot['portionFixes']) {
  const ratios = pipe(
    fixes,
    Arr.map((fix) => fix.saidQuantity / fix.realQuantity - 1),
    // A fix nobody could have meant says nothing about the model.
    Arr.filter((ratio) => ratio > -0.8 && ratio < 4),
  );
  if (ratios.length < 10) return null;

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
function targetWeight(profile: {
  targetWeightKg: number | null;
  weightKg: number;
  goal: string;
}): number | null {
  if (profile.targetWeightKg !== null) return profile.targetWeightKg;
  if (profile.goal === 'lose') return profile.weightKg - 2;
  if (profile.goal === 'gain') return profile.weightKg + 2;
  return null;
}

function range(count: number): number[] {
  return Array.from({ length: count }, (unused, index) => index);
}

function mean(values: number[]): number {
  return Option.getOrElse(Num.divide(Num.sumAll(values), values.length), () => 0);
}

function isoDay(date: Date): string {
  return DateTime.formatIsoDateUtc(DateTime.fromDateUnsafe(date));
}

function round1(value: number): number {
  return Num.round(value, 1);
}
