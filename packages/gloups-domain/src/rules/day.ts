import * as Arr from 'effect/Array';
import * as Num from 'effect/Number';
import * as Option from 'effect/Option';
import * as Rec from 'effect/Record';
import * as Schema from 'effect/Schema';

import {
  activityOn,
  adjustAt,
  type BodyFacts,
  bodyOf,
  firstWeight,
  objectiveOn,
  pendingReview,
  type Review,
  timeZoneOf,
  Verdict,
  weightAt,
} from './body.ts';
import { dayKey, dayWindow, localHour } from './calendar.ts';
import { type Meal, MealType, MealView, mealView } from './meal.ts';
import { type DayObjective, macroTargets, usualActivity } from './nutrition.ts';
import { PlannedMeal } from './planned.ts';
import type { Profile } from './profile.ts';

/** The only question a scale cannot answer: was the day liveable. */
export const HungerLevel = Schema.Literals(['ok', 'hungry', 'veryHungry']);
export type HungerLevel = typeof HungerLevel.Type;

/** From this hour the day is asked about even when its last meal is not in. */
const LATE_HOUR = 21;
/** The main moments, latest first: the day's last meal is the first one not gone without. */
const LAST_FIRST: readonly MealType[] = ['dinner', 'lunch', 'breakfast'];

/** Used until the user has been through onboarding. */
const FALLBACK_BUDGET_KCAL = 2000;
const FALLBACK_TARGETS = { proteinG: 100, carbG: 250, fatG: 70, fiberG: 30 };

/** What the rules read of one day. */
export interface DayFacts {
  /** In any order. */
  readonly meals: readonly Meal[];
  /** The plates still being read, and those that could not be. */
  readonly reading: readonly { readonly failed: unknown }[];
  /** In any order. */
  readonly plans: readonly PlannedMeal[];
  readonly hunger: HungerLevel | null;
  /** The meals said to have been skipped that day, a fast rather than a gap. */
  readonly fasted: readonly MealType[];
}

const Macro = Schema.Struct({ consumedG: Schema.Finite, targetG: Schema.Finite });

/** The whole day as a screen, the coach or an agent reads it. */
export const DaySummary = Schema.Struct({
  budgetKcal: Schema.Int,
  baseBudgetKcal: Schema.Int,
  activeKcal: Schema.Int,
  /** What a device has recorded, counted or not: only a day above the profile counts it. */
  activeDoneKcal: Schema.Int,
  /** The three figures the objective is made of, so it can be read as an addition. */
  restingKcal: Schema.Int,
  movingKcal: Schema.Int,
  /** The ordinary day's movement: movingKcal above it is the watch's share. */
  usualMovingKcal: Schema.Int,
  usualSource: Schema.Literals(['watch', 'profile']),
  /** Today, how much more the watch must record before the objective rises. */
  untilRaiseKcal: Schema.Int,
  /** The fortnight the usual day is read from, days off the wrist marked. */
  recentActivity: Schema.Array(
    Schema.Struct({ date: Schema.String, activeKcal: Schema.Finite, worn: Schema.Boolean }),
  ),
  deltaKcal: Schema.Int,
  /** What the fortnight reviews have added or taken off, on top of the formula. */
  adjustKcal: Schema.Int,
  /** Set on the day a review moved the objective, until the notice is seen. */
  adjustment: Schema.NullOr(Verdict),
  /** What is planned for the rest of the day, in its order, and what it would add. */
  planned: Schema.Array(PlannedMeal),
  plannedKcal: Schema.Int,
  /** Tonight's answer, once given. */
  hunger: Schema.NullOr(HungerLevel),
  fasted: Schema.Array(MealType),
  /** True in the evening, while the day has not been answered for. */
  asksHunger: Schema.Boolean,
  steps: Schema.Int,
  /** Whether the day was measured by a device or estimated from the profile. */
  objectiveSource: Schema.Literals(['measured', 'estimated']),
  consumedKcal: Schema.Int,
  remainingKcal: Schema.Int,
  protein: Macro,
  carb: Macro,
  fat: Macro,
  fiber: Macro,
  /** Grams of ethanol and the calories they carry; no target, only a fact. */
  alcoholG: Schema.Finite,
  /** The plates still being read. */
  pendingCount: Schema.Int,
  /** In the order they were eaten. */
  meals: Schema.Array(MealView),
});
export type DaySummary = typeof DaySummary.Type;

/**
 * No profile means no activity level to conflict with, so a measured burn
 * simply adds to the stand-in budget.
 */
function standIn(measuredKcal: number): DayObjective {
  return {
    baseKcal: FALLBACK_BUDGET_KCAL,
    activeKcal: measuredKcal,
    activeDoneKcal: measuredKcal,
    restingKcal: FALLBACK_BUDGET_KCAL,
    movingKcal: measuredKcal,
    usualMovingKcal: 0,
    usualSource: 'profile',
    untilRaiseKcal: 0,
    deltaKcal: 0,
    adjustKcal: 0,
    source: measuredKcal === 0 ? 'estimated' : 'measured',
  };
}

function verdictOf({ at: _at, acknowledged: _acknowledged, undoneAt: _undoneAt, ...verdict }: Review): Verdict {
  return verdict;
}

/** The objective and the macro targets of one day, from the profile when there is one. */
function askedOf(date: string, body: BodyFacts, now: number, measuredKcal: number) {
  const { profile } = body;
  if (profile === null) return { objective: standIn(measuredKcal), targets: FALLBACK_TARGETS };

  // A past day keeps the body and the corrections it had; today, the profile
  // already holds the latest weighing. The goal is always the one of now: the
  // body keeps no earlier one.
  const { end } = dayWindow(date, profile.timeZone);
  const weightKg = end < now ? (weightAt(body.weighIns, end) ?? profile.weightKg) : profile.weightKg;
  const adjustKcal = adjustAt(body.reviews, end, body.adjustKcal);
  const objective = objectiveOn({ body, profile, date, weightKg, adjustKcal, measured: true, now });
  return {
    objective,
    targets: macroTargets(
      objective.baseKcal + objective.activeKcal,
      bodyOf({ profile, weightKg, now }),
      profile.targetWeightKg,
    ),
  };
}

/** The whole day, worked out from what was logged and what is known of the body. */
export function daySummary(input: {
  readonly date: string;
  readonly day: DayFacts;
  readonly body: BodyFacts;
  readonly now: number;
}): DaySummary {
  const { date, day, body, now } = input;
  const timeZone = timeZoneOf(body);
  const today = date === dayKey(now, timeZone);

  const goneWithout = [...(body.profile?.skippedMoments ?? []), ...day.fasted];
  const lastMoment = Option.getOrNull(Arr.findFirst(LAST_FIRST, (moment) => !goneWithout.includes(moment)));

  const activity = activityOn(body.activity, date);
  const { objective, targets } = askedOf(date, body, now, activity?.activeKcal ?? 0);
  const pending = today ? pendingReview(body.reviews) : null;
  // The day of someone expecting only counts a correction that adds: no news of another.
  const review = body.profile?.expecting === true && (pending?.deltaKcal ?? 0) <= 0 ? null : pending;

  const meals = Arr.map(
    [...day.meals].sort((left, right) => left.eatenAt - right.eatenAt),
    mealView,
  );
  // To the tenth, so 0.1 g and 0.2 g read 0.3 g and not float dust.
  const sum = (pick: (meal: MealView) => number) => Num.round(Num.sumAll(Arr.map(meals, pick)), 1);
  const budgetKcal = objective.baseKcal + objective.activeKcal;
  const consumedKcal = sum((meal) => meal.totalKcal);
  // A plan already eaten is a meal like any other: it must not be counted twice.
  const planned = Arr.filter(day.plans, (plan) => plan.doneMealId === null).sort(
    (left, right) => MealType.literals.indexOf(left.mealType) - MealType.literals.indexOf(right.mealType),
  );

  return {
    budgetKcal,
    baseBudgetKcal: objective.baseKcal,
    activeKcal: objective.activeKcal,
    activeDoneKcal: objective.activeDoneKcal,
    restingKcal: objective.restingKcal,
    movingKcal: objective.movingKcal,
    usualMovingKcal: objective.usualMovingKcal,
    usualSource: objective.usualSource,
    // Only a day still running can be moved by moving.
    untilRaiseKcal: today ? objective.untilRaiseKcal : 0,
    recentActivity: usualActivity(body.activity, date).days,
    deltaKcal: objective.deltaKcal,
    adjustKcal: objective.adjustKcal,
    adjustment: review === null ? null : verdictOf(review),
    planned,
    plannedKcal: Num.sumAll(Arr.map(planned, (plan) => plan.totalKcal)),
    hunger: day.hunger,
    fasted: day.fasted,
    // Asked once the day's last meal is in, when the day can be judged and
    // the phone is in hand anyway, or late in the evening whatever was noted.
    // Never twice, never on a day already answered for.
    asksHunger:
      today &&
      day.hunger === null &&
      (Arr.some(day.meals, (meal) => meal.mealType === lastMoment) || localHour(now, timeZone) >= LATE_HOUR),
    steps: activity?.steps ?? 0,
    objectiveSource: objective.source,
    consumedKcal,
    remainingKcal: budgetKcal - consumedKcal,
    protein: { consumedG: sum((meal) => meal.proteinG), targetG: targets.proteinG },
    carb: { consumedG: sum((meal) => meal.carbG), targetG: targets.carbG },
    fat: { consumedG: sum((meal) => meal.fatG), targetG: targets.fatG },
    fiber: { consumedG: sum((meal) => meal.fiberG), targetG: targets.fiberG },
    alcoholG: sum((meal) => meal.alcoholG),
    pendingCount: Arr.filter(day.reading, (one) => one.failed === null).length,
    meals,
  };
}

/** The objective a day had in the history, with the body of that day. */
export function pastObjective(input: {
  readonly body: BodyFacts;
  readonly profile: Profile;
  readonly date: string;
  readonly now: number;
}): DayObjective {
  const { body, profile, date, now } = input;
  const { end } = dayWindow(date, profile.timeZone);
  // A day still running reads the profile, as the day screen does. One before
  // the first reading takes that reading.
  const weightKg =
    end >= now
      ? profile.weightKg
      : (weightAt(body.weighIns, end) ?? firstWeight(body.weighIns) ?? profile.weightKg);
  return objectiveOn({
    body,
    profile,
    date,
    weightKg,
    adjustKcal: adjustAt(body.reviews, end, body.adjustKcal),
    measured: date <= dayKey(now, profile.timeZone),
    now,
  });
}

/** What each of these days asked of the person, so a day's total has its objective beside it. */
export function dayObjectives(input: {
  readonly body: BodyFacts;
  readonly dates: readonly string[];
  readonly now: number;
}): Record<string, number> {
  const { body, now } = input;
  const { profile } = body;
  if (profile === null) return {};
  return Rec.fromEntries(
    Arr.map(input.dates, (date) => {
      const objective = pastObjective({ body, profile, date, now });
      return [date, objective.baseKcal + objective.activeKcal] as const;
    }),
  );
}
