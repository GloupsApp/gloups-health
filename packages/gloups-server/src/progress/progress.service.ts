import { Effect } from 'effect';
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
  USUAL_WINDOW_DAYS,
} from '@mioum/contracts';
import type { Database } from '../db/database';
import { adjustAt, weightAt } from '../objective/history';
import { MIN_LOGGED_SHARE, MIN_WEIGH_INS, WINDOW_DAYS } from '../objective/adapt.service';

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

export class ProgressService {
  constructor(private readonly db: Database) {}

  /** The days alone, for the coach, which asks for any window up to three months. */
  days(userId: string, count: number, now: Date = new Date()) {
    return Effect.gen({ self: this }, function* () {
      const read = yield* this.read(userId, count, now);
      return range(count).map((offset) => read.point(read.shift(read.today, offset - count + 1)));
    });
  }

  get(userId: string, now: Date = new Date()) {
    return Effect.gen({ self: this }, function* () {
      const read = yield* this.read(userId, LOOKBACK_DAYS, now);
      const { profile, today, startedOn, shift, point, weights, evenings } = read;
      const goal = (profile?.goal.toLowerCase() ?? 'maintain') as Goal;

      // One reading per day, the last of the day, so a curious morning does not count twice.
      const daily = new Map<string, number>();
      for (const entry of weights) daily.set(dayKey(entry.measuredAt, read.timeZone), entry.kg);
      const samples = [...daily.entries()].map(([date, kg]) => ({ date, kg }));
      const smoothed = smoothWeights(samples);
      const windowFrom = shift(today, -(WINDOW_DAYS - 1));
      const windowSamples = samples.filter((sample) => sample.date >= windowFrom);
      const trend = weightTrend(windowSamples);

      const month = range(MONTH_DAYS).map((offset) => point(shift(today, offset - MONTH_DAYS + 1)));
      const recent = month.slice(-RECENT_DAYS);

      // Evenings are keyed on the calendar day they were answered for.
      const recentFrom = shift(today, -(RECENT_DAYS - 1));
      const recentEvenings = evenings.filter((evening) => isoDay(evening.date) >= recentFrom);
      const proteinTarget = profile === undefined ? 0 : this.proteinTarget(profile, now);
      const factor = hungerFactor(
        recentEvenings.map((evening) => {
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
      const sinceStart = smoothed.findIndex((reading) => reading.date >= startedOn);
      const first = sinceStart === -1 ? smoothed.at(-1) : smoothed[sinceStart];
      const trajectory = this.trajectory({
        goal,
        target,
        trend,
        windowCount: windowSamples.length,
        activityLevel: (profile?.activityLevel.toLowerCase() ?? 'moderate') as ActivityLevel,
        now,
      });

      const monday = shift(today, -((new Date(`${today}T12:00:00.000Z`).getUTCDay() + 6) % 7));
      const week = range(7).map((offset) => point(shift(monday, offset)));
      const soFar = week.filter((day) => day.date <= today);
      // Today is still being eaten: counted whole, it would pull the average down.
      const counted = soFar.filter((day) => day.date !== today && day.logged && day.complete);

      return {
        goal,
        startedOn,
        activityLevel: (profile?.activityLevel.toLowerCase() ?? 'moderate') as ActivityLevel,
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
            : milestones(sinceStart === -1 ? [] : smoothed.slice(sinceStart), first.kg, target),
        consistency: {
          logged: recent.filter((day) => day.logged).length,
          of: RECENT_DAYS,
        },
        balance: this.balance(read, month, trend),
        hunger: {
          answered: recentEvenings.length,
          hungry: recentEvenings.filter((evening) => evening.level > 0).length,
          factor,
        },
        corrections: yield* this.corrections(userId),
        week: {
          days: week,
          averageKcal: averageOfLogged(counted),
          // Read against the same days as the average; with none yet, the line still needs a height.
          budgetKcal: Math.round(mean((counted.length > 0 ? counted : soFar).map((day) => day.budgetKcal))),
        },
        recap: this.recap(read, monday, smoothed, goal, factor),
        month,
      };
    });
  }

  /** Everything the screen is built from, read once. */
  private read(userId: string, lookbackDays: number, now: Date) {
    return Effect.gen({ self: this }, function* () {
      const from = new Date(startOfDay(now).getTime() - (lookbackDays + 1) * DAY_MS);

      const [profile, meals, activity, weights, evenings, adjustments, fasts] = yield* Effect.all(
        [
          this.db.query.profile.findFirst({
            where: { userId },
            with: {
              user: {
                columns: {
                  budgetAdjustKcal: true,
                  reviewAfter: true,
                  createdAt: true,
                },
              },
            },
          }),
          this.db.query.meal.findMany({
            where: { userId, eatenAt: { gte: from }, status: 'ANALYZED' },
            columns: {
              eatenAt: true,
              mealType: true,
              totalKcal: true,
              proteinG: true,
              carbG: true,
              fatG: true,
              fiberG: true,
            },
          }),
          // The fortnight before the first day too, for its usual day.
          this.db.query.activityDay.findMany({
            where: {
              userId,
              date: {
                gte: new Date(from.getTime() - USUAL_WINDOW_DAYS * DAY_MS),
              },
            },
          }),
          // The whole history: the trend and each day's body read readings from before the install too.
          this.db.query.weightEntry.findMany({
            where: { userId },
            orderBy: { measuredAt: 'asc' },
            columns: { measuredAt: true, kg: true },
          }),
          this.db.query.hungerDay.findMany({
            where: { userId, date: { gte: from } },
            orderBy: { date: 'asc' },
            columns: { date: true, level: true },
          }),
          this.db.query.budgetAdjustment.findMany({
            where: { userId },
            columns: { createdAt: true, deltaKcal: true, undoneAt: true },
          }),
          this.db.query.fastedMoment.findMany({
            where: { userId, date: { gte: from } },
            columns: { date: true, mealType: true },
          }),
        ],
        { concurrency: 'unbounded' },
      );

      const timeZone = profile?.timeZone ?? 'Europe/Paris';
      const today = dayKey(now, timeZone);
      const shift = (date: string, offset: number) =>
        isoDay(new Date(Date.parse(`${date}T00:00:00.000Z`) + offset * DAY_MS));
      const byDate = new Map(activity.map((day) => [isoDay(day.date), day]));
      const readings = activity.map((day) => ({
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
        const sex = profile.sex.toLowerCase() as Sex;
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
          activityLevel: profile.activityLevel.toLowerCase() as ActivityLevel,
          goal: profile.goal.toLowerCase() as Goal,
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
        covered.set(key, [...(covered.get(key) ?? []), mealType.toLowerCase() as MealType]);
      for (const fast of fasts) cover(isoDay(fast.date), fast.mealType);
      const eatenMoments = new Map<string, MealType[]>();

      for (const meal of meals) {
        const key = dayKey(meal.eatenAt, timeZone);
        const moment = meal.mealType.toLowerCase() as MealType;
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

      const skipped = (profile?.skippedMoments ?? []).map((moment) => moment.toLowerCase() as MealType);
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
        evenings: evenings as Evening[],
        moments: (date: string) => eatenMoments.get(date) ?? [],
        byMoment: (date: string) => consumed.get(date)?.byMoment ?? new Map<MealType, number>(),
      };
    });
  }

  /** The date, or why there is none, in the order the top of the screen tells it. */
  private trajectory(input: {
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
  private balance(
    read: Effect.Success<ReturnType<ProgressService['read']>>,
    month: DayPoint[],
    trend: { ratePerWeekKg: number } | null,
  ): Progress['balance'] {
    if (read.profile === undefined) return null;
    const window = month.slice(-WINDOW_DAYS - 1, -1).filter((day) => day.complete && day.logged);
    if (window.length < MIN_BALANCE_DAYS) return null;

    const eatenKcal = Math.round(mean(window.map((day) => day.consumedKcal)));
    const spentKcal = Math.round(
      mean(
        window.map((day) => {
          const objective = read.objectiveFor(day.date)!;
          return objective.restingKcal + objective.movingKcal;
        }),
      ),
    );
    const windowFrom = read.shift(read.today, -WINDOW_DAYS);
    const weighIns = read.weights.filter(
      (entry) => dayKey(entry.measuredAt, read.timeZone) >= windowFrom,
    ).length;
    const thick = window.length >= WINDOW_DAYS * MIN_LOGGED_SHARE && weighIns >= MIN_WEIGH_INS;

    return {
      spentKcal,
      eatenKcal,
      expectedKgPerWeek: Math.round((((eatenKcal - spentKcal) * 7) / KCAL_PER_KG) * 100) / 100,
      observedKgPerWeek: thick && trend !== null ? trend.ratePerWeekKg : null,
      nextReview: read.profile.user.reviewAfter === null ? null : isoDay(read.profile.user.reviewAfter),
    };
  }

  /** Last week, Monday to Sunday, read against the three before it. */
  private recap(
    read: Effect.Success<ReturnType<ProgressService['read']>>,
    monday: string,
    smoothed: { date: string; smoothedKg: number }[],
    goal: Goal,
    factor: 'snack' | 'protein' | null,
  ): WeekRecap | null {
    const weekOf = (weeksBack: number) =>
      range(7).map((offset) => read.point(read.shift(monday, offset - 7 * weeksBack)));
    const last = weekOf(1);
    const loggedDays = last.filter((day) => day.logged).length;
    if (loggedDays === 0) return null;

    const complete = last.filter((day) => day.logged && day.complete);
    const proteinOf = (days: DayPoint[]) => {
      const counted = days.filter((day) => day.logged && day.complete);
      return counted.length === 0 ? null : mean(counted.map((day) => day.proteinG));
    };
    // The trend on the last reading at or before a day.
    const trendOn = (date: string) =>
      smoothed.filter((point) => point.date <= date).at(-1)?.smoothedKg ?? null;
    const deltaOf = (weeksBack: number) => {
      const end = trendOn(read.shift(monday, -1 - 7 * (weeksBack - 1)));
      const start = trendOn(read.shift(monday, -1 - 7 * weeksBack));
      return end === null || start === null ? null : round1(end - start);
    };

    const start = read.shift(monday, -7);
    const averageKcal = averageOfLogged(last);
    const budgetKcal = Math.round(mean(last.map((day) => day.budgetKcal)));
    const facts = {
      goal,
      completeDays: complete.length,
      loggedDays,
      averageKcal,
      budgetKcal,
      proteinG: proteinOf(last) ?? 0,
      previousProteinG: [2, 3, 4].map((weeksBack) => proteinOf(weekOf(weeksBack))),
      trendDeltaKg: deltaOf(1),
      previousTrendDeltaKg: deltaOf(2),
      hungryEvenings: read.evenings.filter(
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
      suggestionMoment: suggestion === 'over_budget' ? this.heaviestMoment(read, complete, budgetKcal) : null,
      previous: [2, 3, 4].map(deltaOf),
    };
  }

  /** The moment that went furthest past its share of the budget, over the complete days. */
  private heaviestMoment(
    read: Effect.Success<ReturnType<ProgressService['read']>>,
    days: DayPoint[],
    budgetKcal: number,
  ): MealType | null {
    let heaviest: { moment: MealType; over: number } | null = null;
    for (const moment of Object.keys(MEAL_SHARE) as MealType[]) {
      const eaten = mean(days.map((day) => read.byMoment(day.date).get(moment) ?? 0));
      const over = eaten / (budgetKcal * MEAL_SHARE[moment]);
      if (heaviest === null || over > heaviest.over) heaviest = { moment, over };
    }
    return heaviest?.moment ?? null;
  }

  private proteinTarget(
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
    now: Date,
  ): number {
    return computeDailyBudget({
      body: {
        sex: profile.sex.toLowerCase() as Sex,
        ageYears: ageFromBirthYear(profile.birthYear, now),
        heightCm: profile.heightCm,
        weightKg: profile.weightKg,
      },
      activityLevel: profile.activityLevel.toLowerCase() as ActivityLevel,
      goal: profile.goal.toLowerCase() as Goal,
      rateKgPerWeek: profile.rateKgPerWeek,
      targetWeightKg: profile.targetWeightKg,
    }).proteinG;
  }

  /** Ten corrections is where a pattern starts to show through the noise. */
  private corrections(userId: string) {
    return Effect.gen({ self: this }, function* () {
      const fixes = yield* this.db.query.portionFix.findMany({
        where: { userId, realQuantity: { gt: 0 } },
        orderBy: { createdAt: 'desc' },
        limit: 60,
        columns: { saidQuantity: true, realQuantity: true },
      });
      const ratios = fixes
        .map((fix) => fix.saidQuantity / fix.realQuantity - 1)
        // A fix nobody could have meant says nothing about the model.
        .filter((ratio) => ratio > -0.8 && ratio < 4);
      if (ratios.length < 10) return null;

      return {
        count: ratios.length,
        bias: Math.round(mean(ratios) * 100) / 100,
        spread: Math.round(mean(ratios.map(Math.abs)) * 100) / 100,
      };
    });
  }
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
  if (profile.goal === 'LOSE') return profile.weightKg - 2;
  if (profile.goal === 'GAIN') return profile.weightKg + 2;
  return null;
}

function range(count: number): number[] {
  return Array.from({ length: count }, (unused, index) => index);
}

function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;
}

function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
