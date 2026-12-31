import * as Arr from 'effect/Array';
import * as Num from 'effect/Number';

import { type BodyFacts, objectiveOn, type Verdict } from './body.ts';
import { DAY_MS, dayKey, utcDay } from './calendar.ts';
import type { JournalDay } from './journal.ts';
import { KCAL_PER_KG, MAX_SAFE_DEFICIT_RATIO, MIN_BUDGET_KCAL } from './nutrition.ts';
import { isCompleteDay } from './progress.ts';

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
/** Under this share of the window, the missing days explain the gap better than the body does. */
export const MIN_LOGGED_SHARE = 0.75;
/** Readings per window; water and salt move a body a kilo either way. */
export const MIN_WEIGH_INS = 10;
/** Half the measured gap per review: the next one sees the rest, if it is real. */
const GAIN = 0.5;
/** Smaller than this and the correction is noise wearing a number. */
const MIN_STEP_KCAL = 150;
/** Bigger than this and the loop hunts instead of settling. */
export const MAX_STEP_KCAL = 200;
/** If the formula were out by more than this, something else is wrong. */
export const MAX_ADJUST_KCAL = 600;
/** Evenings answered for, below which hunger has nothing to say. */
const MIN_HUNGER_ANSWERS = 8;
/** Hungry more often than this and the day is not liveable as it stands. */
const STRAINED_SHARE = 0.5;

interface ReviewSchedule {
  /** When the next verdict is due. */
  readonly due: number;
  /** Where the window it reads starts. */
  readonly since: number;
  readonly windowDays: number;
}

type Reviewed = Pick<BodyFacts, 'startedAt' | 'reviewAfter'>;

export function reviewSchedule(input: { readonly body: Reviewed; readonly now: number }): ReviewSchedule {
  const { body, now } = input;
  // The first review waits for a full window past the settling week.
  const settled = body.startedAt + SETTLING_DAYS * DAY_MS;
  const since = Math.max(now - WINDOW_DAYS * DAY_MS, settled);
  return {
    due: body.reviewAfter ?? settled + WINDOW_DAYS * DAY_MS,
    since,
    windowDays: Math.round((now - since) / DAY_MS),
  };
}

interface ReviewOutcome {
  /** When to look again. */
  readonly reviewAfter: number;
  /** Null when there is nothing to say. */
  readonly verdict: Verdict | null;
  /** The whole correction from now on, the same as before unless the verdict moved it. */
  readonly adjustKcal: number;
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
 *
 * Null before a review is due. `days` may reach further back than the window:
 * what falls outside it is left out here.
 */
export function reviewBudget(input: {
  readonly body: BodyFacts;
  readonly days: readonly JournalDay[];
  readonly now: number;
}): ReviewOutcome | null {
  const { body, now } = input;
  const { profile } = body;
  const { due, since, windowDays } = reviewSchedule(input);
  if (due > now) return null;

  // A person without a profile has nothing to judge yet, and a thin window
  // says nothing either: look again tomorrow.
  const tomorrow = { reviewAfter: now + DAY_MS, verdict: null, adjustKcal: body.adjustKcal };
  if (profile === null) return tomorrow;
  // Pregnant or breastfeeding, a weight moves for reasons an energy balance does not know.
  if (profile.expecting) return { ...tomorrow, reviewAfter: now + REVIEW_DAYS * DAY_MS };

  // The same arithmetic as the day screen, floor included, so a notice never
  // announces a figure the day does not show.
  const day = objectiveOn({
    body,
    profile,
    date: dayKey(now, profile.timeZone),
    weightKg: profile.weightKg,
    adjustKcal: 0,
    measured: false,
    now,
  });
  const floor = MIN_BUDGET_KCAL[profile.sex];
  const spends = day.restingKcal + day.movingKcal;
  const unfloored = spends + day.deltaKcal;
  const current = Math.max(floor, unfloored + body.adjustKcal);

  // What is dated by the day alone counts once the whole day is in the window.
  const dayBefore = utcDay(since - 1);

  // Each day's total, keeping only the days written through to the end: a
  // meal said to be skipped, or usually gone without, is a fast, not a gap.
  const eatenOn: number[] = [];
  for (const { meals, fasted, date } of input.days) {
    const inside = Arr.filter(meals, (meal) => meal.eatenAt >= since);
    if (inside.length === 0) continue;
    const consumedKcal = Num.sumAll(Arr.map(inside, (meal) => meal.totalKcal));
    const covered = [...Arr.map(inside, (meal) => meal.mealType), ...(date > dayBefore ? fasted : [])];
    if (isCompleteDay({ consumedKcal, budgetKcal: current, covered, skipped: profile.skippedMoments })) {
      eatenOn.push(consumedKcal);
    }
  }
  const daysLogged = eatenOn.length;
  const weighIns = Arr.filter(body.weighIns, (reading) => reading.at >= since);
  const observed =
    daysLogged === 0 || daysLogged < windowDays * MIN_LOGGED_SHARE || weighIns.length < MIN_WEIGH_INS
      ? null
      : kgPerWeek(weighIns);
  if (observed === null) return tomorrow;

  const asked = profile.goal === 'lose' ? -profile.rateKgPerWeek : profile.goal === 'gain' ? profile.rateKgPerWeek : 0;

  // What the body spends, read from what went in and what the scale kept,
  // then the day that would move it at the asked pace.
  const eaten = Num.sumAll(eatenOn) / daysLogged;
  const spent = eaten - (observed * KCAL_PER_KG) / 7;
  const target = spent + (asked * KCAL_PER_KG) / 7;
  const wanted = Math.round(((target - current) * GAIN) / 25) * 25;

  // The loop obeys the same limits as the profile: a quarter of what this
  // person spends, and the floor Gloups does not prescribe under.
  const lowest = Math.max(floor, Math.round(spends * (1 - MAX_SAFE_DEFICIT_RATIO)));
  const evenings = Arr.filter(input.days, (one) => one.hunger !== null && one.date > dayBefore);
  const hungryDays = Arr.filter(evenings, (one) => one.hunger !== 'ok').length;

  const outcome = (verdict: Verdict['verdict'] | null, adjustKcal: number, budgetKcal: number): ReviewOutcome => ({
    reviewAfter: now + REVIEW_DAYS * DAY_MS,
    adjustKcal,
    verdict:
      verdict === null
        ? null
        : {
            deltaKcal: adjustKcal - body.adjustKcal,
            budgetKcal,
            observedKgPerWeek: Num.round(observed, 2),
            askedKgPerWeek: asked,
            daysLogged,
            weighIns: weighIns.length,
            hungryDays,
            verdict,
          },
  });

  // Losing faster than asked on days under the floor: the objective is not
  // what is wrong, and moving it would only follow the person further down.
  if (asked < 0 && eaten < lowest && observed < asked) return outcome('under_floor', body.adjustKcal, current);

  // The scale says what the body does; the evenings say what can be held.
  // Enough answers and hungry more often than not means the day is already
  // as thin as this person can live with, whatever the weight allows. Nothing
  // is taken away, and the notice offers the two ways out that actually work:
  // a gentler rate, or a week at what she spends.
  const strained = evenings.length >= MIN_HUNGER_ANSWERS && hungryDays / evenings.length > STRAINED_SHARE;
  if (strained && wanted <= 0) {
    return outcome(Math.abs(wanted) < MIN_STEP_KCAL ? 'strained' : 'held', body.adjustKcal, current);
  }

  const step = Num.clamp(wanted, { minimum: -MAX_STEP_KCAL, maximum: MAX_STEP_KCAL });
  const budgetKcal = Math.max(lowest, current + step);
  const adjust = Num.clamp(budgetKcal - unfloored, { minimum: -MAX_ADJUST_KCAL, maximum: MAX_ADJUST_KCAL });
  const delta = adjust - body.adjustKcal;
  // A cut the floors turn into a raise, on a rate chosen past them, is no
  // answer to the scale.
  if (Math.abs(wanted) < MIN_STEP_KCAL || Math.abs(delta) < MIN_STEP_KCAL || Math.sign(delta) !== Math.sign(step)) {
    return outcome(null, body.adjustKcal, current);
  }

  return outcome('adjusted', adjust, Math.max(floor, unfloored + adjust));
}

/**
 * The slope of the window in kilograms a week, by least squares, so one
 * heavy morning cannot decide the verdict.
 */
function kgPerWeek(readings: BodyFacts['weighIns']): number | null {
  const points = Arr.map(readings, (reading) => ({ day: reading.at / DAY_MS, kg: reading.kg }));
  const meanDay = Num.sumAll(Arr.map(points, ({ day }) => day)) / points.length;
  const meanKg = Num.sumAll(Arr.map(points, ({ kg }) => kg)) / points.length;

  let top = 0;
  let bottom = 0;
  for (const { day, kg } of points) {
    top += (day - meanDay) * (kg - meanKg);
    bottom += (day - meanDay) ** 2;
  }

  return bottom === 0 ? null : (top / bottom) * 7;
}
