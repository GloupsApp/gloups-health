import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import { dual, pipe } from 'effect/Function';
import * as Num from 'effect/Number';
import * as Schema from 'effect/Schema';

import { addDays } from './calendar.ts';

export const Sex = Schema.Literals(['male', 'female']);
export type Sex = typeof Sex.Type;

export const ActivityLevel = Schema.Literals(['sedentary', 'light', 'moderate', 'active', 'athlete']);
export type ActivityLevel = typeof ActivityLevel.Type;

export const Goal = Schema.Literals(['lose', 'maintain', 'gain']);
export type Goal = typeof Goal.Type;

export interface BodyInput {
  readonly sex: Sex;
  readonly ageYears: number;
  readonly heightCm: number;
  readonly weightKg: number;
}

interface BudgetInput {
  readonly body: BodyInput;
  readonly activityLevel: ActivityLevel;
  readonly goal: Goal;
  readonly rateKgPerWeek: number;
  /** Where the person is heading; their current weight when they say nothing. */
  readonly targetWeightKg?: number | null;
  /** The watch's ordinary day, which replaces the activity level once known. */
  readonly usualMovingKcal?: number | null;
  /** What the fortnight reviews have added or taken off, as the day screen counts it. */
  readonly adjustKcal?: number;
}

export interface DailyBudget {
  readonly baseKcal: number;
  /** What the profile spends on an ordinary day, before the goal takes its cut. */
  readonly maintenanceKcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
}

export const ACTIVITY_MULTIPLIER: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  athlete: 1.9,
};

/** A kilogram of body fat is worth roughly 7700 kcal. */
export const KCAL_PER_KG = 7700;

/** The lowest day worth prescribing, from the usual clinical floors. */
export const MIN_BUDGET_KCAL: Record<Sex, number> = { male: 1500, female: 1200 };

/** Mifflin-St Jeor was fitted on adults; a growing body needs more than it says. */
export const ADULT_AGE = 18;

/** Below this BMI the WHO speaks of underweight: losing is never proposed there. */
export const LOWEST_HEALTHY_BMI = 18.5;

export function lowestHealthyKg(heightCm: number): number {
  return Math.ceil(LOWEST_HEALTHY_BMI * (heightCm / 100) ** 2);
}

/**
 * Protein and the fat floor are set on the weight being aimed at rather than
 * the one carried: per kilo of a body still to be lost, they crowd out
 * everything else and ask for a diet nobody chose. 1.6 g is the top of what
 * keeps muscle through a deficit without weight training.
 */
export const PROTEIN_G_PER_KG = 1.6;
/** Without a target, kilos past a BMI of 25 are mostly fat, which asks for no protein. */
export const REFERENCE_BMI = 25;
export const FAT_RATIO_OF_KCAL = 0.3;
/** Below this, fat intake starts costing hormones, deficit or not. */
const MIN_FAT_G_PER_KG = 0.6;

/** A deficit past this share of maintenance is not a plan, it is a crash. */
export const MAX_SAFE_DEFICIT_RATIO = 0.25;
/** 14 g per 1000 kcal, the usual clinical rule, floored at the 30 g ANSES asks of every adult. */
const FIBER_G_PER_1000_KCAL = 14;
export const MIN_FIBER_G = 30;

export function computeBasalMetabolicRate(body: BodyInput): number {
  const base = 10 * body.weightKg + 6.25 * body.heightCm - 5 * body.ageYears;
  return Math.round(body.sex === 'male' ? base + 5 : base - 161);
}

/** What the goal asks of a single day, negative when losing weight. */
export const dailyDeltaKcal: {
  (rateKgPerWeek: number): (goal: Goal) => number;
  (goal: Goal, rateKgPerWeek: number): number;
} = dual(2, (goal: Goal, rateKgPerWeek: number): number => {
  const daily = (rateKgPerWeek * KCAL_PER_KG) / 7;
  return goal === 'lose' ? -daily : goal === 'gain' ? daily : 0;
});

/** The ordinary day, through the same arithmetic as the day screen so the two never differ. */
export function computeDailyBudget(input: BudgetInput): DailyBudget {
  const day = computeDayObjective({
    sex: input.body.sex,
    basalMetabolicRate: computeBasalMetabolicRate(input.body),
    activityLevel: input.activityLevel,
    goal: input.goal,
    rateKgPerWeek: input.rateKgPerWeek,
    measuredKcal: null,
    usualMovingKcal: input.usualMovingKcal ?? null,
    adjustKcal: input.adjustKcal ?? 0,
  });

  return {
    baseKcal: day.baseKcal,
    maintenanceKcal: day.restingKcal + day.movingKcal,
    ...macroTargets(day.baseKcal, input.body, input.targetWeightKg ?? null),
  };
}

/** The macros `macroTargets` cuts from a day's budget. */
type DayMacroTargets = Omit<DailyBudget, 'baseKcal' | 'maintenanceKcal'>;

/**
 * Protein first, then a floor of fat, and carbohydrates take what is left:
 * they are the only one of the three a body has no strict need for. Past
 * them, fat gives way, under its floor if it must: the macros never add up to
 * more than the day holds.
 */
export const macroTargets: {
  (body: BodyInput, targetWeightKg: number | null): (budgetKcal: number) => DayMacroTargets;
  (budgetKcal: number, body: BodyInput, targetWeightKg: number | null): DayMacroTargets;
} = dual(3, (budgetKcal: number, body: BodyInput, targetWeightKg: number | null): DayMacroTargets => {
  const forWeight =
    targetWeightKg ?? Math.min(body.weightKg, REFERENCE_BMI * (body.heightCm / 100) ** 2);
  // A cap under zero leaves nothing, as it did before the floor was applied.
  const proteinG = Num.clamp(Math.round(forWeight * PROTEIN_G_PER_KG), {
    minimum: 0,
    maximum: Math.max(0, Math.floor(budgetKcal / 4)),
  });
  const fatG = Num.clamp(Math.round(Math.max(forWeight * MIN_FAT_G_PER_KG, (budgetKcal * FAT_RATIO_OF_KCAL) / 9)), {
    minimum: 0,
    maximum: Math.max(0, Math.floor((budgetKcal - proteinG * 4) / 9)),
  });
  const carbG = Math.max(0, Math.round((budgetKcal - proteinG * 4 - fatG * 9) / 4));
  const fiberG = Math.max(MIN_FIBER_G, Math.round((budgetKcal / 1000) * FIBER_G_PER_1000_KCAL));

  return { proteinG, carbG, fatG, fiberG };
});

/**
 * The fastest weekly loss that keeps the deficit inside a quarter of what the
 * person actually spends, rounded down to the quarter kilo the app offers.
 */
export function safeRateKgPerWeek(maintenanceKcal: number): number {
  if (!(maintenanceKcal > 0)) return 0;
  const allowed = (maintenanceKcal * MAX_SAFE_DEFICIT_RATIO * 7) / KCAL_PER_KG;
  return Math.max(0.25, Math.floor(allowed * 4) / 4);
}

/**
 * The fastest weekly gain that builds muscle more than fat, as a share of the
 * weight: 0.25 to 0.5% (Iraki et al. 2019).
 */
export const MAX_GAIN_SHARE = 0.005;

/** That pace, rounded down to the quarter kilo the app offers. */
export function safeGainKgPerWeek(weightKg: number): number {
  return Math.max(0.25, Math.floor(weightKg * MAX_GAIN_SHARE * 4) / 4);
}

/** In UTC, so the phone and the server agree on the age. */
export const ageFromBirthYear: {
  (now: number): (birthYear: number) => number;
  (birthYear: number, now: number): number;
} = dual(
  2,
  (birthYear: number, now: number): number => DateTime.getPartUtc(DateTime.makeUnsafe(now), 'year') - birthYear,
);

export interface ObjectiveInput {
  readonly sex: Sex;
  readonly basalMetabolicRate: number;
  readonly activityLevel: ActivityLevel;
  readonly goal: Goal;
  readonly rateKgPerWeek: number;
  /** What the watch recorded that day, null when nothing was read. */
  readonly measuredKcal: number | null;
  /** The ordinary day's movement from the watch's last fortnight, null under a week of it. */
  readonly usualMovingKcal: number | null;
  /** What the scale has taught us since, on top of the formula. */
  readonly adjustKcal?: number;
}

export interface DayObjective {
  /** What can be eaten today before movement: the whole of it on an ordinary day. */
  readonly baseKcal: number;
  /** The movement the watch pays for once the day runs past the usual one. */
  readonly activeKcal: number;
  /** What the device has actually recorded, counted or not. */
  readonly activeDoneKcal: number;
  /** The day's resting energy, so the objective can be read as an addition. */
  readonly restingKcal: number;
  /** What the objective pays for movement: the usual day, plus the watch's share above it. */
  readonly movingKcal: number;
  /** The ordinary day's movement, from the watch or, failing a week of it, the profile. */
  readonly usualMovingKcal: number;
  readonly usualSource: 'watch' | 'profile';
  /** What the watch must still record before the day rises; 0 without a watch history. */
  readonly untilRaiseKcal: number;
  /** The goal's daily shift: negative when losing weight. */
  readonly deltaKcal: number;
  /** What the fortnight reviews have added or taken off since. */
  readonly adjustKcal: number;
  readonly source: 'measured' | 'estimated';
}

/**
 * Wrist devices overstate what movement burns, often by a fifth or more: of
 * what the watch sees beyond the usual day, only this share is paid back in food.
 */
export const WATCH_CREDIT = 0.5;

/** How far back the usual day is read. */
export const USUAL_WINDOW_DAYS = 14;
/** Under this share of a typical day, the watch was off the wrist rather than the person still. */
const WORN_SHARE = 0.15;
/** Fewer worn days than this and an average is a guess: the profile answers instead. */
const USUAL_MIN_DAYS = 7;

interface ActivityReading {
  readonly date: string;
  readonly activeKcal: number;
}

/** The days `usualActivity` read, and the ordinary day they average to. */
interface UsualActivity {
  readonly usualKcal: number | null;
  readonly days: readonly (ActivityReading & { readonly worn: boolean })[];
}

/**
 * The fortnight before `date`, one entry per day, each marked worn or not,
 * and the ordinary day the worn ones average to.
 */
export const usualActivity: {
  (date: string): (readings: readonly ActivityReading[]) => UsualActivity;
  (readings: readonly ActivityReading[], date: string): UsualActivity;
} = dual(2, (readings: readonly ActivityReading[], date: string): UsualActivity => {
  const byDate = new Map(Arr.map(readings, (reading) => [reading.date, reading.activeKcal] as const));
  const window = Array.from({ length: USUAL_WINDOW_DAYS }, (_, index) => {
    const day = addDays(date, index - USUAL_WINDOW_DAYS);
    return { date: day, activeKcal: byDate.get(day) ?? 0 };
  });

  const sorted = pipe(
    window,
    Arr.map((day) => day.activeKcal),
    Arr.filter((kcal) => kcal > 0),
    Arr.sort(Num.Order),
  );
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const days = Arr.map(window, (day) => ({
    ...day,
    worn: day.activeKcal > 0 && day.activeKcal >= median * WORN_SHARE,
  }));
  const worn = Arr.filter(days, (day) => day.worn);

  return {
    usualKcal:
      worn.length < USUAL_MIN_DAYS
        ? null
        : Math.round(Num.sumAll(Arr.map(worn, (day) => day.activeKcal)) / worn.length),
    days,
  };
});

/**
 * The usual day sets the objective and a watch can only raise it, once the
 * whole of that usual day is behind it: a charging hour never costs a meal,
 * and a figure that moves only one way is one people can follow.
 */
export function computeDayObjective(input: ObjectiveInput): DayObjective {
  const delta = dailyDeltaKcal(input.goal, input.rateKgPerWeek);
  const adjust = input.adjustKcal ?? 0;
  const usual =
    input.usualMovingKcal ??
    input.basalMetabolicRate * (ACTIVITY_MULTIPLIER[input.activityLevel] - 1);
  const done = input.measuredKcal ?? 0;
  const counted = done > usual;
  // Each part is rounded on its own and the total is their sum, so the page
  // that spells out the addition always lands on the figure.
  const usualKcal = Math.round(usual);
  const deltaKcal = Math.round(delta);
  // The watch's share rides on top of the floor: a bonus the floor swallowed
  // would be a promise the day does not keep.
  const bonus = counted ? Math.round((done - usual) * WATCH_CREDIT) : 0;
  const moving = usualKcal + bonus;
  const total =
    Math.max(MIN_BUDGET_KCAL[input.sex], input.basalMetabolicRate + usualKcal + deltaKcal + adjust) + bonus;
  // The moving share is part of the day, never more than all of it.
  const activeKcal = counted ? Math.min(total, moving) : 0;

  return {
    baseKcal: Math.max(0, total - activeKcal),
    activeKcal,
    activeDoneKcal: Math.round(done),
    restingKcal: input.basalMetabolicRate,
    movingKcal: moving,
    usualMovingKcal: usualKcal,
    usualSource: input.usualMovingKcal === null ? 'profile' : 'watch',
    untilRaiseKcal:
      input.usualMovingKcal === null || counted ? 0 : Math.max(1, Math.ceil(usual - done)),
    deltaKcal,
    adjustKcal: adjust,
    source: counted ? 'measured' : 'estimated',
  };
}
