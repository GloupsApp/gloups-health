import { Array as Arr, Function } from 'effect';
import {
  activityLevelSchema,
  ageFromBirthYear,
  computeDailyBudget,
  goalSchema,
  lowestHealthyKg,
  mealTypeSchema,
  safeRateKgPerWeek,
  sexSchema,
  type ActivityLevel,
  type Goal,
  type MealType,
  type Sex,
  parse,
} from '@gloups/contracts';

export interface ProfileInput {
  sex: Sex;
  birthYear: number;
  heightCm: number;
  weightKg: number;
  activityLevel: ActivityLevel;
  goal: Goal;
  rateKgPerWeek: number;
  /** Where the person wants to end up. Null when they only want to maintain. */
  targetWeightKg: number | null;
  timeZone: string;
  /** Pregnant or breastfeeding. */
  expecting: boolean;
  /** The meals usually gone without, a fasted morning for one. */
  skippedMoments: MealType[];
}

export interface ProfileView extends ProfileInput {
  baseBudgetKcal: number;
  proteinTargetG: number;
  carbTargetG: number;
  fatTargetG: number;
  fiberTargetG: number;
  /** What the profile spends on an ordinary day, before the goal takes its cut. */
  maintenanceKcal: number;
  /** The quickest weekly loss that keeps the deficit reasonable. */
  safeRateKgPerWeek: number;
  /** The watch's ordinary day, which stands in for the activity level once known. */
  usualMovingKcal: number | null;
  /** The fortnight reviews' correction, already in baseBudgetKcal as it is on the day screen. */
  adjustKcal: number;
}

/** The profile as it is stored. */
export interface StoredProfile {
  readonly sex: string;
  readonly birthYear: number;
  readonly heightCm: number;
  readonly weightKg: number;
  readonly activityLevel: string;
  readonly goal: string;
  readonly rateKgPerWeek: number;
  readonly targetWeightKg: number | null;
  readonly timeZone: string;
  readonly expecting: boolean;
  readonly skippedMoments: string[] | null;
}

export function toStored(input: ProfileInput) {
  return {
    sex: input.sex,
    birthYear: input.birthYear,
    heightCm: input.heightCm,
    weightKg: input.weightKg,
    activityLevel: input.activityLevel,
    goal: input.goal,
    rateKgPerWeek: input.rateKgPerWeek,
    targetWeightKg: input.goal === 'maintain' ? null : input.targetWeightKg,
    timeZone: input.timeZone,
    expecting: input.expecting,
    skippedMoments: [...new Set(input.skippedMoments)],
  };
}

export function fromStored(stored: StoredProfile): ProfileInput {
  return {
    sex: parse(sexSchema, stored.sex),
    birthYear: stored.birthYear,
    heightCm: stored.heightCm,
    weightKg: stored.weightKg,
    activityLevel: parse(activityLevelSchema, stored.activityLevel),
    goal: parse(goalSchema, stored.goal),
    rateKgPerWeek: stored.rateKgPerWeek,
    targetWeightKg: stored.targetWeightKg,
    timeZone: stored.timeZone,
    expecting: stored.expecting,
    skippedMoments: Arr.map(stored.skippedMoments ?? [], (moment) => parse(mealTypeSchema, moment)),
  };
}

/**
 * Why this goal is not one the app will compute a deficit for, if it is not.
 * Losing weight from an already low weight, or towards one, is refused; so is
 * losing during a pregnancy or with a baby at the breast, which need more,
 * never less.
 */
export function goalRefusal(input: ProfileInput): 'underweight' | 'expecting' | null {
  if (input.goal !== 'lose') return null;
  const floor = lowestHealthyKg(input.heightCm);
  if (input.weightKg < floor || (input.targetWeightKg !== null && input.targetWeightKg < floor)) {
    return 'underweight';
  }
  return input.expecting ? 'expecting' : null;
}

export const profileView: {
  (usualMovingKcal: number | null, adjustKcal: number, now: Date): (input: ProfileInput) => ProfileView;
  (input: ProfileInput, usualMovingKcal: number | null, adjustKcal: number, now: Date): ProfileView;
} = Function.dual(4, (input: ProfileInput, usualMovingKcal: number | null, adjustKcal: number, now: Date): ProfileView => {
  const body = {
    sex: input.sex,
    ageYears: ageFromBirthYear(input.birthYear, now),
    heightCm: input.heightCm,
    weightKg: input.weightKg,
  };

  const budget = computeDailyBudget({
    body,
    activityLevel: input.activityLevel,
    goal: input.goal,
    rateKgPerWeek: input.rateKgPerWeek,
    targetWeightKg: input.targetWeightKg,
    usualMovingKcal,
    adjustKcal,
  });

  return {
    ...input,
    baseBudgetKcal: budget.baseKcal,
    proteinTargetG: budget.proteinG,
    carbTargetG: budget.carbG,
    fatTargetG: budget.fatG,
    fiberTargetG: budget.fiberG,
    maintenanceKcal: budget.maintenanceKcal,
    safeRateKgPerWeek: safeRateKgPerWeek(budget.maintenanceKcal),
    usualMovingKcal,
    adjustKcal,
  };
});

