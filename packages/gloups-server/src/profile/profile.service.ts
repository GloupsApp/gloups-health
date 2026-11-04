import { Injectable } from '@nestjs/common';
import {
  ageFromBirthYear,
  computeDailyBudget,
  dayKey,
  safeRateKgPerWeek,
  usualActivity,
  USUAL_WINDOW_DAYS,
  type ActivityLevel,
  type Goal,
  type MealType,
  type Sex,
} from '@mioum/contracts';
import { PrismaService } from '../prisma/prisma.service';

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

@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  /** Nothing derived is written down: a stored target goes stale the day a
   * formula moves, and one profile then disagrees with the next. */
  async save(userId: string, input: ProfileInput, now = new Date()): Promise<ProfileView> {
    const data = {
      sex: input.sex.toUpperCase() as 'MALE' | 'FEMALE',
      birthYear: input.birthYear,
      heightCm: input.heightCm,
      weightKg: input.weightKg,
      activityLevel: input.activityLevel.toUpperCase() as
        | 'SEDENTARY' | 'LIGHT' | 'MODERATE' | 'ACTIVE' | 'ATHLETE',
      goal: input.goal.toUpperCase() as 'LOSE' | 'MAINTAIN' | 'GAIN',
      rateKgPerWeek: input.rateKgPerWeek,
      targetWeightKg: input.goal === 'maintain' ? null : input.targetWeightKg,
      timeZone: input.timeZone,
      expecting: input.expecting,
      skippedMoments: [...new Set(input.skippedMoments)].map(
        (moment) => moment.toUpperCase() as 'BREAKFAST' | 'LUNCH' | 'DINNER',
      ),
    };

    await this.prisma.profile.upsert({
      where: { userId },
      update: data,
      create: { userId, ...data },
    });

    // The onboarding weight is the first point of the curve.
    await this.prisma.weightEntry.upsert({
      where: { userId_measuredAt: { userId, measuredAt: startOfDay(now) } },
      update: { kg: input.weightKg },
      create: { userId, measuredAt: startOfDay(now), kg: input.weightKg, source: 'MANUAL' },
    });

    return view({ ...input, targetWeightKg: data.targetWeightKg }, await this.usual(userId, input.timeZone, now), now);
  }

  async get(userId: string, now = new Date()): Promise<ProfileView | null> {
    const profile = await this.prisma.profile.findUnique({ where: { userId } });
    if (!profile) return null;

    return view(
      {
        sex: profile.sex.toLowerCase() as Sex,
        birthYear: profile.birthYear,
        heightCm: profile.heightCm,
        weightKg: profile.weightKg,
        activityLevel: profile.activityLevel.toLowerCase() as ActivityLevel,
        goal: profile.goal.toLowerCase() as Goal,
        rateKgPerWeek: profile.rateKgPerWeek,
        targetWeightKg: profile.targetWeightKg,
        timeZone: profile.timeZone,
        expecting: profile.expecting,
        skippedMoments: profile.skippedMoments.map((moment) => moment.toLowerCase() as MealType),
      },
      await this.usual(userId, profile.timeZone, now),
      now,
    );
  }

  private async usual(userId: string, timeZone: string, now: Date): Promise<number | null> {
    const days = await this.prisma.activityDay.findMany({
      where: { userId, date: { gte: new Date(now.getTime() - (USUAL_WINDOW_DAYS + 1) * 86_400_000) } },
      select: { date: true, activeKcal: true },
    });
    return usualActivity(
      days.map((day) => ({ date: day.date.toISOString().slice(0, 10), activeKcal: day.activeKcal })),
      dayKey(now, timeZone),
    ).usualKcal;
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
