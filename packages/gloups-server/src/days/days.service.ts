import { Injectable } from '@nestjs/common';
import {
  ageFromBirthYear,
  computeBasalMetabolicRate,
  computeDayObjective,
  dayKey,
  dayWindow,
  macroTargets,
  summariseDay,
  type ActivityLevel,
  type DaySummary,
  type Goal,
  type Meal,
  type MealType,
  type Sex,
  usualActivity,
  USUAL_WINDOW_DAYS,
} from '@mioum/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { toDomainMeal } from './mappers';
import { AdaptService } from '../objective/adapt.service';
import { adjustAt, weightAt } from '../objective/history';
import { PlannedService } from '../planned/planned.service';
import type { HungerLevel } from '@mioum/contracts';

/** Stored as a number, spoken as a word. */
const LEVELS: HungerLevel[] = ['ok', 'hungry', 'veryHungry'];
/** Before this, the evening has not happened yet. */
const EVENING_HOUR = 19;

/** One formatter per zone: building one costs far more than using it. */
const HOURS = new Map<string, Intl.DateTimeFormat>();

export function localHour(now: Date, timeZone: string): number {
  let hours = HOURS.get(timeZone);
  if (hours === undefined) {
    hours = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone });
    HOURS.set(timeZone, hours);
  }
  return Number(hours.format(now));
}

const DAY_MS = 86_400_000;

/** Used until the user has been through onboarding. */
const FALLBACK_BUDGET_KCAL = 2000;
const FALLBACK_TARGETS = { proteinG: 100, carbG: 250, fatG: 70, fiberG: 30 };

@Injectable()
export class DaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adapt: AdaptService,
    private readonly planned: PlannedService,
  ) {}

  async history(
    userId: string,
    options: { before?: Date; limit: number; query?: string },
  ): Promise<{ meals: Meal[]; nextBefore: string | null; objectives: Record<string, number> }> {
    const rows = await this.prisma.meal.findMany({
      where: {
        userId,
        status: 'ANALYZED',
        ...(options.before === undefined ? {} : { eatenAt: { lt: options.before } }),
        ...(options.query === undefined
          ? {}
          : {
              OR: [
                { title: { contains: options.query, mode: 'insensitive' } },
                { items: { some: { name: { contains: options.query, mode: 'insensitive' } } } },
              ],
            }),
      },
      include: { items: true, photos: true },
      orderBy: { eatenAt: 'desc' },
      // One extra row tells us whether there is a next page, without a count.
      take: options.limit + 1,
    });

    const page = rows.slice(0, options.limit);
    const meals = page.map(toDomainMeal);

    return {
      meals,
      nextBefore:
        rows.length > options.limit ? (page.at(-1)?.eatenAt.toISOString() ?? null) : null,
      // A day's total means nothing without the day's objective beside it.
      objectives: await this.objectivesFor(userId, meals),
    };
  }

  private async objectivesFor(userId: string, meals: Meal[]): Promise<Record<string, number>> {
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
      include: { user: { select: { budgetAdjustKcal: true } } },
    });
    if (profile === null) return {};

    const timeZone = profile.timeZone;
    const dates = [...new Set(meals.map((meal) => dayKey(meal.eatenAt, timeZone)))];
    if (dates.length === 0) return {};
    const span = [...dates].sort();

    const [activity, weights, adjustments] = await Promise.all([
      // Each day also reads the fortnight before it, for its usual day.
      this.prisma.activityDay.findMany({
        where: {
          userId,
          date: {
            gte: new Date(Date.parse(`${span[0]}T00:00:00.000Z`) - USUAL_WINDOW_DAYS * DAY_MS),
            lte: new Date(`${span[span.length - 1]}T00:00:00.000Z`),
          },
        },
        select: { date: true, activeKcal: true },
      }),
      this.prisma.weightEntry.findMany({
        where: { userId },
        orderBy: { measuredAt: 'asc' },
        select: { measuredAt: true, kg: true },
      }),
      this.prisma.budgetAdjustment.findMany({
        where: { userId },
        select: { createdAt: true, deltaKcal: true, undoneAt: true },
      }),
    ]);
    const readings = activity.map((day) => ({ date: day.date.toISOString().slice(0, 10), activeKcal: day.activeKcal }));
    const byDate = new Map(readings.map((reading) => [reading.date, reading.activeKcal]));

    const now = new Date();
    return Object.fromEntries(
      dates.map((date) => {
        const end = dayWindow(date, timeZone).end;
        // A day still running reads the profile, as the day screen does.
        const weightKg = end >= now ? profile.weightKg : (weightAt(weights, end) ?? weights[0]?.kg ?? profile.weightKg);
        const objective = computeDayObjective({
          sex: profile.sex.toLowerCase() as Sex,
          basalMetabolicRate: computeBasalMetabolicRate(bodyOf({ ...profile, weightKg }, now)),
          activityLevel: profile.activityLevel.toLowerCase() as ActivityLevel,
          goal: profile.goal.toLowerCase() as Goal,
          rateKgPerWeek: profile.rateKgPerWeek,
          adjustKcal: adjustAt(adjustments, end, profile.user.budgetAdjustKcal),
          measuredKcal: byDate.get(date) ?? null,
          usualMovingKcal: usualActivity(readings, date).usualKcal,
        });
        return [date, objective.baseKcal + objective.activeKcal];
      }),
    );
  }

  /** Tonight's answer, which the fortnight review reads back later. */
  async setHunger(userId: string, level: HungerLevel, now: Date = new Date()): Promise<void> {
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
      select: { timeZone: true },
    });
    const date = new Date(`${dayKey(now, profile?.timeZone ?? 'Europe/Paris')}T00:00:00.000Z`);
    const value = LEVELS.indexOf(level);

    await this.prisma.hungerDay.upsert({
      where: { userId_date: { userId, date } },
      create: { userId, date, level: value },
      update: { level: value },
    });
  }

  /**
   * A meal said to have been skipped that day, or taken back. A fast is a meal
   * not eaten, not one left unwritten, and the day reads as whole with it.
   */
  async setFasted(userId: string, date: string, mealType: MealType, fasted: boolean): Promise<void> {
    const key = {
      userId,
      date: new Date(`${date}T00:00:00.000Z`),
      mealType: mealType.toUpperCase() as 'BREAKFAST' | 'LUNCH' | 'DINNER',
    };
    if (fasted) {
      await this.prisma.fastedMoment.upsert({
        where: { userId_date_mealType: key },
        create: key,
        update: {},
      });
    } else {
      await this.prisma.fastedMoment.deleteMany({ where: key });
    }
  }

  async getDay(userId: string, date: string, now: Date = new Date()): Promise<DaySummary> {
    const profile = await this.prisma.profile.findUnique({ where: { userId } });
    const timeZone = profile?.timeZone ?? 'Europe/Paris';

    // The fortnight review lives here: it costs one query on every other day,
    // and no screen has to remember to ask for it. Today only: reading back
    // through the journal must not move anything.
    const today = date === dayKey(now, timeZone);
    if (today) await this.adapt.review(userId, now);

    const { budgetAdjustKcal: current } = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { budgetAdjustKcal: true },
    });
    const { start: dayStart, end: dayEnd } = dayWindow(date, timeZone);

    // A past day keeps the body and the corrections it had; today, the
    // profile already holds the latest weighing.
    let adjust = current;
    let weightKg = profile?.weightKg ?? 0;
    if (!today && profile !== null && dayEnd < now) {
      const [adjustments, reading] = await Promise.all([
        this.prisma.budgetAdjustment.findMany({
          where: { userId },
          select: { createdAt: true, deltaKcal: true, undoneAt: true },
        }),
        this.prisma.weightEntry.findFirst({
          where: { userId, measuredAt: { lte: dayEnd } },
          orderBy: { measuredAt: 'desc' },
          select: { kg: true },
        }),
      ]);
      adjust = adjustAt(adjustments, dayEnd, current);
      weightKg = reading?.kg ?? weightKg;
    }

    const [readings, meals, hungerRow, planned, fasted] = await Promise.all([
      // Activity days are keyed by the calendar date the phone read them under;
      // the fortnight before is the usual day the objective starts from.
      this.prisma.activityDay.findMany({
        where: {
          userId,
          date: {
            gte: new Date(Date.parse(`${date}T00:00:00.000Z`) - USUAL_WINDOW_DAYS * DAY_MS),
            lte: new Date(`${date}T00:00:00.000Z`),
          },
        },
        select: { date: true, activeKcal: true, steps: true },
      }),
      this.prisma.meal.findMany({
        where: { userId, eatenAt: { gte: dayStart, lte: dayEnd } },
        include: { items: true, photos: true },
        orderBy: { eatenAt: 'asc' },
      }),
      this.prisma.hungerDay.findUnique({
        where: { userId_date: { userId, date: new Date(`${date}T00:00:00.000Z`) } },
        select: { level: true },
      }),
      this.planned.list(userId, date, date),
      this.prisma.fastedMoment.findMany({
        where: { userId, date: new Date(`${date}T00:00:00.000Z`) },
        select: { mealType: true },
      }),
    ]);

    const activity = readings.find((reading) => reading.date.toISOString().slice(0, 10) === date) ?? null;
    const usual = usualActivity(
      readings.map((reading) => ({ date: reading.date.toISOString().slice(0, 10), activeKcal: reading.activeKcal })),
      date,
    );
    const objective =
      profile === null
        ? // No profile means no activity level to conflict with, so a measured
          // burn simply adds to the stand-in budget.
          {
            baseKcal: FALLBACK_BUDGET_KCAL,
            activeKcal: activity?.activeKcal ?? 0,
            activeDoneKcal: activity?.activeKcal ?? 0,
            restingKcal: FALLBACK_BUDGET_KCAL,
            movingKcal: activity?.activeKcal ?? 0,
            usualMovingKcal: 0,
            usualSource: 'profile' as const,
            untilRaiseKcal: 0,
            deltaKcal: 0,
            adjustKcal: 0,
            source: (activity === null || activity.activeKcal === 0 ? 'estimated' : 'measured') as
              | 'measured'
              | 'estimated',
          }
        : computeDayObjective({
            sex: profile.sex.toLowerCase() as Sex,
            basalMetabolicRate: computeBasalMetabolicRate(bodyOf({ ...profile, weightKg }, now)),
            activityLevel: profile.activityLevel.toLowerCase() as ActivityLevel,
            goal: profile.goal.toLowerCase() as Goal,
            rateKgPerWeek: profile.rateKgPerWeek,
            adjustKcal: adjust,
            measuredKcal: activity?.activeKcal ?? null,
            usualMovingKcal: usual.usualKcal,
          });

    return summariseDay({
      baseBudgetKcal: objective.baseKcal,
      activeKcal: objective.activeKcal,
      activeDoneKcal: objective.activeDoneKcal,
      restingKcal: objective.restingKcal,
      movingKcal: objective.movingKcal,
      usualMovingKcal: objective.usualMovingKcal,
      usualSource: objective.usualSource,
      // Only a day still running can be moved by moving.
      untilRaiseKcal: today ? objective.untilRaiseKcal : 0,
      recentActivity: usual.days,
      deltaKcal: objective.deltaKcal,
      adjustKcal: objective.adjustKcal,
      adjustment: today ? await this.adapt.pending(userId) : null,
      hunger: hungerRow === null ? null : LEVELS[hungerRow.level],
      fasted: fasted.map((one) => one.mealType.toLowerCase() as MealType),
      // Asked in the evening, when the day can be judged and the phone is in
      // hand anyway. Never twice, never on a day already answered for.
      asksHunger: today && hungerRow === null && localHour(now, timeZone) >= EVENING_HOUR,
      steps: activity?.steps ?? 0,
      objectiveSource: objective.source,
      targets:
        profile === null
          ? FALLBACK_TARGETS
          : macroTargets(
              objective.baseKcal + objective.activeKcal,
              bodyOf({ ...profile, weightKg }, now),
              profile.targetWeightKg,
            ),
      meals: meals.map(toDomainMeal),
      planned,
    });
  }
}

function bodyOf(
  profile: { sex: string; birthYear: number; heightCm: number; weightKg: number },
  now: Date,
) {
  return {
    sex: profile.sex.toLowerCase() as Sex,
    ageYears: ageFromBirthYear(profile.birthYear, now),
    heightCm: profile.heightCm,
    weightKg: profile.weightKg,
  };
}
