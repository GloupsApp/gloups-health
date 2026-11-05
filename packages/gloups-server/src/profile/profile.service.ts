import {
  activityLevelSchema,
  ageFromBirthYear,
  computeDailyBudget,
  dayKey,
  goalSchema,
  mealTypeSchema,
  safeRateKgPerWeek,
  sexSchema,
  usualActivity,
  USUAL_WINDOW_DAYS,
  type ActivityLevel,
  type Goal,
  type Kitchen,
  type MealType,
  type Sex,
} from '@mioum/contracts';
import { and, eq, gte } from 'drizzle-orm';
import { Effect } from 'effect';
import type { Database } from '../db/database';
import { activityDay, profile, user, weightEntry } from '../db/schema';
import { lockWeightHistory } from '../progress/infrastructure/weight-lock';
import { UnauthorizedException } from '../http/errors';
import { readExport } from './export';
import { readKitchen } from './kitchen';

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
}

const SEX = { male: 'MALE', female: 'FEMALE' } as const satisfies Record<Sex, Uppercase<Sex>>;
const ACTIVITY = {
  sedentary: 'SEDENTARY',
  light: 'LIGHT',
  moderate: 'MODERATE',
  active: 'ACTIVE',
  athlete: 'ATHLETE',
} as const satisfies Record<ActivityLevel, Uppercase<ActivityLevel>>;
const GOAL = {
  lose: 'LOSE',
  maintain: 'MAINTAIN',
  gain: 'GAIN',
} as const satisfies Record<Goal, Uppercase<Goal>>;
const MOMENT = {
  breakfast: 'BREAKFAST',
  lunch: 'LUNCH',
  dinner: 'DINNER',
  snack: 'SNACK',
} as const satisfies Record<MealType, Uppercase<MealType>>;

export class ProfileService {
  constructor(private readonly db: Database) {}

  /** Nothing derived is written down: a stored target goes stale the day a
   * formula moves, and one profile then disagrees with the next. */
  save(userId: string, input: ProfileInput, now = new Date()) {
    return Effect.gen({ self: this }, function* () {
      const data = {
        sex: SEX[input.sex],
        birthYear: input.birthYear,
        heightCm: input.heightCm,
        weightKg: input.weightKg,
        activityLevel: ACTIVITY[input.activityLevel],
        goal: GOAL[input.goal],
        rateKgPerWeek: input.rateKgPerWeek,
        targetWeightKg: input.goal === 'maintain' ? null : input.targetWeightKg,
        timeZone: input.timeZone,
        expecting: input.expecting,
        skippedMoments: [...new Set(input.skippedMoments)].map((moment) => MOMENT[moment]),
      };

      yield* this.db.transaction((tx) =>
        Effect.gen(function* () {
          yield* lockWeightHistory(tx, userId);
          yield* tx
            .insert(profile)
            .values({ userId, ...data })
            .onConflictDoUpdate({ target: profile.userId, set: data });

          // The onboarding weight is the first point of the curve.
          yield* tx
            .insert(weightEntry)
            .values({
              userId,
              measuredAt: startOfDay(now),
              kg: input.weightKg,
              source: 'MANUAL',
            })
            .onConflictDoUpdate({
              target: [weightEntry.userId, weightEntry.measuredAt],
              set: { kg: input.weightKg },
            });
        }),
      );

      return view(
        { ...input, targetWeightKg: data.targetWeightKg },
        yield* this.usual(userId, input.timeZone, now),
        now,
      );
    });
  }

  get(userId: string, now = new Date()) {
    return Effect.gen({ self: this }, function* () {
      const [stored] = yield* this.db.select().from(profile).where(eq(profile.userId, userId));
      if (!stored) return null;

      return view(
        {
          sex: sexSchema.parse(stored.sex.toLowerCase()),
          birthYear: stored.birthYear,
          heightCm: stored.heightCm,
          weightKg: stored.weightKg,
          activityLevel: activityLevelSchema.parse(stored.activityLevel.toLowerCase()),
          goal: goalSchema.parse(stored.goal.toLowerCase()),
          rateKgPerWeek: stored.rateKgPerWeek,
          targetWeightKg: stored.targetWeightKg,
          timeZone: stored.timeZone,
          expecting: stored.expecting,
          skippedMoments: (stored.skippedMoments ?? []).map((moment) =>
            mealTypeSchema.parse(moment.toLowerCase()),
          ),
        },
        yield* this.usual(userId, stored.timeZone, now),
        now,
      );
    });
  }

  tier(userId: string) {
    return Effect.gen({ self: this }, function* () {
      const [account] = yield* this.db.select({ tier: user.tier }).from(user).where(eq(user.id, userId));
      if (!account) return yield* Effect.fail(new UnauthorizedException('user_no_longer_exists'));
      return account.tier === 'PAID' ? 'paid' : 'free';
    });
  }

  kitchen(userId: string) {
    return readKitchen(this.db, userId);
  }

  saveKitchen(userId: string, kitchen: Kitchen) {
    return Effect.gen({ self: this }, function* () {
      const [account] = yield* this.db
        .update(user)
        .set(kitchen)
        .where(eq(user.id, userId))
        .returning({ id: user.id });
      if (!account) return yield* Effect.fail(new UnauthorizedException('user_no_longer_exists'));
    });
  }

  export(userId: string) {
    return readExport(this.db, userId);
  }

  forget(userId: string) {
    return Effect.gen({ self: this }, function* () {
      yield* this.db.delete(user).where(eq(user.id, userId));
    });
  }

  private usual(userId: string, timeZone: string, now: Date) {
    return Effect.gen({ self: this }, function* () {
      const from = new Date(now.getTime() - (USUAL_WINDOW_DAYS + 1) * 86_400_000);
      const days = yield* this.db
        .select({ date: activityDay.date, activeKcal: activityDay.activeKcal })
        .from(activityDay)
        .where(and(eq(activityDay.userId, userId), gte(activityDay.date, from)));
      return usualActivity(
        days.map((day) => ({
          date: day.date.toISOString().slice(0, 10),
          activeKcal: day.activeKcal,
        })),
        dayKey(now, timeZone),
      ).usualKcal;
    });
  }
}

function view(input: ProfileInput, usualMovingKcal: number | null, now: Date): ProfileView {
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
  };
}

function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
