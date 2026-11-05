import {
  isCompleteDay,
  KCAL_PER_KG,
  MAX_SAFE_DEFICIT_RATIO,
  MIN_BUDGET_KCAL,
  ageFromBirthYear,
  computeBasalMetabolicRate,
  computeDayObjective,
  dayKey,
  type ActivityLevel,
  type Goal,
  type MealType,
  type Sex,
  usualActivity,
} from '@gloups/contracts';

/** How often the verdict is given. */
const REVIEW_DAYS = 14;
/**
 * How far back it looks. Over a fortnight, a scale's daily half kilo of water
 * leaves the slope uncertain by some 300 kcal a day; four weeks bring that
 * under what a step moves.
 */
export const WINDOW_DAYS = 28;
/** The first week sheds water and glycogen, not fat: it never enters a window. */
const SETTLING_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Under this share of the window, the missing days explain the gap better than the body does. */
export const MIN_LOGGED_SHARE = 0.75;
/** Readings per window; water and salt move a body a kilo either way. */
export const MIN_WEIGH_INS = 10;
/** Half the measured gap per review: the next one sees the rest, if it is real. */
const GAIN = 0.5;
/** Smaller than this and the correction is noise wearing a number. */
const MIN_STEP_KCAL = 150;
/** Bigger than this and the loop hunts instead of settling. */
const MAX_STEP_KCAL = 200;
/** If the formula were out by more than this, something else is wrong. */
const MAX_TOTAL_KCAL = 600;
/** Evenings answered for, below which hunger has nothing to say. */
const MIN_HUNGER_ANSWERS = 8;
/** Hungry more often than this and the day is not liveable as it stands. */
const STRAINED_SHARE = 0.5;

export interface Adjustment {
  id: string;
  deltaKcal: number;
  budgetKcal: number;
  observedKgPerWeek: number;
  askedKgPerWeek: number;
  daysLogged: number;
  weighIns: number;
  hungryDays: number;
  /**
   * adjusted: the calories moved. held: they would have gone down, and the
   * evenings said no. strained: the weight obeys and the person does not, so
   * the rate itself is what needs to give. under_floor: the weight falls
   * faster than asked on days eaten under the floor, so the day is the gap.
   */
  verdict: 'adjusted' | 'held' | 'strained' | 'under_floor';
}

/**
 * Closes the loop the formulas leave open. Mifflin-St Jeor and the 7700 kcal
 * per kilo are population averages, out by up to fifteen percent on any one
 * body, and a photo's portions carry an error of their own. Both show up as
 * the same symptom: the weight does not move the way it was asked to.
 *
 * So every fortnight the last four weeks are read as an energy balance: what
 * was logged, minus what the scale says the body stored, is what this person
 * actually spends. The objective moves half way towards that figure plus the
 * asked deficit, only when the window is honestly logged and weighed, and
 * never by more than two hundred calories at a time. Reading the intake keeps
 * the loop from chasing a flat scale that comes from eating over the day.
 */
export interface ReviewAccount {
  readonly createdAt: Date;
  readonly reviewAfter: Date | null;
  readonly budgetAdjustKcal: number;
}

export interface ReviewProfile {
  readonly sex: string;
  readonly weightKg: number;
  readonly heightCm: number;
  readonly birthYear: number;
  readonly activityLevel: string;
  readonly goal: string;
  readonly rateKgPerWeek: number;
  readonly timeZone: string;
  readonly skippedMoments: string[] | null;
}

/** What a review reads of the weeks behind it. */
export interface ReviewWindow {
  readonly weights: { measuredAt: Date; kg: number }[];
  readonly meals: { eatenAt: Date; mealType: string; totalKcal: number }[];
  readonly evenings: { level: number }[];
  readonly fasts: { date: Date; mealType: string }[];
  readonly activity: { date: Date; activeKcal: number }[];
}

export interface ReviewOutcome {
  readonly reviewAfter: Date;
  readonly verdict?: Verdict;
  readonly budgetAdjustKcal?: number;
}

/** When the next verdict is due, and the start of the window it reads. */
export function reviewSchedule(account: ReviewAccount, now: Date): { due: Date; since: Date; windowDays: number } {
  // The first review waits for a full window past the settling week.
  const settled = new Date(account.createdAt.getTime() + SETTLING_DAYS * DAY_MS);
  const due = account.reviewAfter ?? new Date(settled.getTime() + WINDOW_DAYS * DAY_MS);
  const since = new Date(Math.max(now.getTime() - WINDOW_DAYS * DAY_MS, settled.getTime()));
  return { due, since, windowDays: Math.round((now.getTime() - since.getTime()) / DAY_MS) };
}

/** A person without a profile has nothing to judge yet: look again tomorrow. */
export function tomorrow(now: Date): Date {
  return new Date(now.getTime() + DAY_MS);
}

/**
 * The verdict on the weeks behind. Pure on purpose: this moves a person's
 * calories, so every floor and step can be checked without a database.
 */
export function reviewBudget(
  account: ReviewAccount,
  profile: ReviewProfile,
  window: ReviewWindow,
  windowDays: number,
  now: Date,
): ReviewOutcome {
  const { weights, meals, evenings, fasts, activity } = window;
    const sex = profile.sex.toLowerCase() as Sex;
    // The same arithmetic as the day screen, floor included, so a notice never
    // announces a figure the day does not show.
    const day = computeDayObjective({
      sex,
      basalMetabolicRate: computeBasalMetabolicRate({
        sex,
        weightKg: profile.weightKg,
        heightCm: profile.heightCm,
        ageYears: ageFromBirthYear(profile.birthYear, now),
      }),
      activityLevel: profile.activityLevel.toLowerCase() as ActivityLevel,
      goal: profile.goal.toLowerCase() as Goal,
      rateKgPerWeek: profile.rateKgPerWeek,
      measuredKcal: null,
      usualMovingKcal: usualActivity(
        activity.map((day) => ({ date: day.date.toISOString().slice(0, 10), activeKcal: day.activeKcal })),
        dayKey(now, profile.timeZone),
      ).usualKcal,
    });
    const spends = day.restingKcal + day.movingKcal;
    const unfloored = spends + day.deltaKcal;
    const current = Math.max(MIN_BUDGET_KCAL[sex], unfloored + account.budgetAdjustKcal);

    // Each day's total, keeping only the days written through to the end: a
    // meal said to be skipped, or usually gone without, is a fast, not a gap.
    const totals = new Map<string, number>();
    const covered = new Map<string, MealType[]>();
    const cover = (key: string, mealType: string) =>
      covered.set(key, [...(covered.get(key) ?? []), mealType.toLowerCase() as MealType]);
    for (const meal of meals) {
      const key = dayKey(meal.eatenAt, profile.timeZone);
      totals.set(key, (totals.get(key) ?? 0) + meal.totalKcal);
      cover(key, meal.mealType);
    }
    for (const fast of fasts) cover(fast.date.toISOString().slice(0, 10), fast.mealType);
    const skipped = (profile.skippedMoments ?? []).map((moment) => moment.toLowerCase() as MealType);
    const complete = [...totals.entries()].filter(([key, kcal]) =>
      isCompleteDay({ consumedKcal: kcal, budgetKcal: current, covered: covered.get(key) ?? [], skipped }),
    );
    const daysLogged = complete.length;
    const observed =
      daysLogged < windowDays * MIN_LOGGED_SHARE || weights.length < MIN_WEIGH_INS
        ? null
        : kgPerWeek(weights);
    if (observed === null) {
      return { reviewAfter: new Date(now.getTime() + DAY_MS) };
    }
    const reviewAfter = new Date(now.getTime() + REVIEW_DAYS * DAY_MS);

    const asked =
      profile.goal === 'LOSE'
        ? -profile.rateKgPerWeek
        : profile.goal === 'GAIN'
          ? profile.rateKgPerWeek
          : 0;

    // What the body spends, read from what went in and what the scale kept,
    // then the day that would move it at the asked pace.
    const eaten = complete.reduce((total, [, kcal]) => total + kcal, 0) / daysLogged;
    const spent = eaten - (observed * KCAL_PER_KG) / 7;
    const target = spent + (asked * KCAL_PER_KG) / 7;
    const wanted = Math.round(((target - current) * GAIN) / 25) * 25;

    // The loop obeys the same limits as the profile: a quarter of what this
    // person spends, and the floor Gloups does not prescribe under.
    const lowest = Math.max(MIN_BUDGET_KCAL[sex], Math.round(spends * (1 - MAX_SAFE_DEFICIT_RATIO)));
    const hungryDays = evenings.filter((evening) => evening.level > 0).length;

    // Losing faster than asked on days under the floor: the objective is not
    // what is wrong, and moving it would only follow the person further down.
    if (asked < 0 && eaten < lowest && observed < asked) {
      return {
        reviewAfter,
        verdict: {
          deltaKcal: 0,
          budgetKcal: current,
          observed,
          asked,
          daysLogged,
          weighIns: weights.length,
          hungryDays,
          verdict: 'under_floor',
        },
      };
    }

    // The scale says what the body does; the evenings say what can be held.
    // Enough answers and hungry more often than not means the day is already
    // as thin as this person can live with, whatever the weight allows.
    const strained = evenings.length >= MIN_HUNGER_ANSWERS && hungryDays / evenings.length > STRAINED_SHARE;

    if (strained && wanted <= 0) {
      // Nothing is taken away, and the notice offers the two ways out that
      // actually work: a gentler rate, or a week at what she spends.
      return {
        reviewAfter,
        verdict: {
          deltaKcal: 0,
          budgetKcal: current,
          observed,
          asked,
          daysLogged,
          weighIns: weights.length,
          hungryDays,
          verdict: Math.abs(wanted) < MIN_STEP_KCAL ? 'strained' : 'held',
        },
      };
    }

    const step = Math.max(-MAX_STEP_KCAL, Math.min(MAX_STEP_KCAL, wanted));
    const budgetKcal = Math.max(lowest, current + step);
    const adjust = Math.max(-MAX_TOTAL_KCAL, Math.min(MAX_TOTAL_KCAL, budgetKcal - unfloored));
    const delta = adjust - account.budgetAdjustKcal;
    // A cut the floors turn into a raise, on a rate chosen past them, is no
    // answer to the scale.
    if (
      Math.abs(wanted) < MIN_STEP_KCAL ||
      Math.abs(delta) < MIN_STEP_KCAL ||
      Math.sign(delta) !== Math.sign(step)
    ) {
      return { reviewAfter };
    }

    return {
      reviewAfter,
      budgetAdjustKcal: adjust,
      verdict: {
        deltaKcal: delta,
        budgetKcal: Math.max(MIN_BUDGET_KCAL[sex], unfloored + adjust),
        observed,
        asked,
        daysLogged,
        weighIns: weights.length,
        hungryDays,
        verdict: 'adjusted',
      },
    };
}

export interface Verdict {
  deltaKcal: number;
  budgetKcal: number;
  observed: number;
  asked: number;
  daysLogged: number;
  weighIns: number;
  hungryDays: number;
  verdict: 'adjusted' | 'held' | 'strained' | 'under_floor';
}

/**
 * The slope of the fortnight in kilograms a week, by least squares, so one
 * heavy morning cannot decide the verdict.
 */
function kgPerWeek(entries: { measuredAt: Date; kg: number }[]): number | null {
  const days = entries.map((entry) => entry.measuredAt.getTime() / DAY_MS);
  const meanDay = days.reduce((total, day) => total + day, 0) / days.length;
  const meanKg = entries.reduce((total, entry) => total + entry.kg, 0) / entries.length;

  let top = 0;
  let bottom = 0;
  for (const [index, day] of days.entries()) {
    top += (day - meanDay) * (entries[index].kg - meanKg);
    bottom += (day - meanDay) ** 2;
  }

  return bottom === 0 ? null : (top / bottom) * 7;
}
