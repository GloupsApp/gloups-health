import { dual } from 'effect/Function';
import * as Schema from 'effect/Schema';

import { MealType } from './meal.ts';
import {
  ActivityLevel,
  ageFromBirthYear,
  computeDailyBudget,
  type DailyBudget,
  Goal,
  lowestHealthyKg,
  safeRateKgPerWeek,
  Sex,
} from './nutrition.ts';

/** What someone says of themselves, and where they want to go. */
export const Profile = Schema.Struct({
  sex: Sex,
  birthYear: Schema.Int,
  heightCm: Schema.Finite,
  /** Always their latest reading. */
  weightKg: Schema.Finite,
  activityLevel: ActivityLevel,
  goal: Goal,
  rateKgPerWeek: Schema.Finite,
  /** Where the person wants to end up. Null when they only want to maintain. */
  targetWeightKg: Schema.NullOr(Schema.Finite),
  timeZone: Schema.String,
  /** Pregnant or breastfeeding. */
  expecting: Schema.Boolean,
  /** The meals usually gone without, a fasted morning for one. */
  skippedMoments: Schema.Array(MealType),
});
export type Profile = typeof Profile.Type;

const isWhole = Schema.is(Profile);

/** As it is kept: no target for someone maintaining, and each skipped moment once. */
function tidyProfile(profile: Profile): Profile {
  return {
    ...profile,
    targetWeightKg: profile.goal === 'maintain' ? null : profile.targetWeightKg,
    skippedMoments: [...new Set(profile.skippedMoments)],
  };
}

/** The profile once this was said of it, tidied. Null while something is still missing. */
export function savedProfile({ known, said }: {
  readonly known: Profile | null;
  readonly said: Partial<Profile>;
}): Profile | null {
  const profile = { ...known, ...said };
  return isWhole(profile) ? tidyProfile(profile) : null;
}

/**
 * Why this goal is not one the app will compute a deficit for, if it is not.
 * Losing weight from the lowest healthy one, or towards less, is refused; so is
 * losing during a pregnancy or with a baby at the breast, which need more,
 * never less.
 */
export function goalRefusal(profile: Profile): 'underweight' | 'expecting' | null {
  if (profile.goal !== 'lose') return null;
  const floor = lowestHealthyKg(profile.heightCm);
  if (profile.weightKg <= floor || (profile.targetWeightKg !== null && profile.targetWeightKg < floor)) {
    return 'underweight';
  }
  return profile.expecting ? 'expecting' : null;
}

/**
 * What the reviews' correction does to this person's day. It never takes from a
 * pregnancy or from breastfeeding, whatever was measured before: they need more,
 * never less.
 */
export const correctionFor: {
  (adjustKcal: number): (profile: Pick<Profile, 'expecting'>) => number;
  (profile: Pick<Profile, 'expecting'>, adjustKcal: number): number;
} = dual(2, (profile: Pick<Profile, 'expecting'>, adjustKcal: number): number =>
  profile.expecting ? Math.max(0, adjustKcal) : adjustKcal,
);

interface ProfileBudget extends DailyBudget {
  /** The correction it counts. */
  readonly adjustKcal: number;
  /** The quickest weekly loss that keeps the deficit reasonable. */
  readonly safeRateKgPerWeek: number;
}

/**
 * What the profile asks of an ordinary day. Worked out when read: a stored
 * target goes stale the day a formula moves.
 */
export function profileBudget(input: {
  readonly profile: Profile;
  /** The watch's ordinary day, which stands in for the activity level once known. */
  readonly usualMovingKcal: number | null;
  /** The fortnight reviews' correction. */
  readonly adjustKcal: number;
  readonly now: number;
}): ProfileBudget {
  const { profile } = input;
  const adjustKcal = correctionFor(profile, input.adjustKcal);
  const budget = computeDailyBudget({
    body: {
      sex: profile.sex,
      ageYears: ageFromBirthYear(profile.birthYear, input.now),
      heightCm: profile.heightCm,
      weightKg: profile.weightKg,
    },
    activityLevel: profile.activityLevel,
    goal: profile.goal,
    rateKgPerWeek: profile.rateKgPerWeek,
    targetWeightKg: profile.targetWeightKg,
    usualMovingKcal: input.usualMovingKcal,
    adjustKcal,
  });
  return { ...budget, adjustKcal, safeRateKgPerWeek: safeRateKgPerWeek(budget.maintenanceKcal) };
}
