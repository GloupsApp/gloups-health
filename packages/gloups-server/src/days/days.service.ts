import { Effect } from 'effect';
import { and, eq } from 'drizzle-orm';
import * as tables from '../db/schema';
import { requireRow } from '../db/rows';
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
import type { Database } from '../db/database';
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

export class DaysService {
  constructor(
    private readonly db: Database,
    private readonly adapt: AdaptService,
    private readonly planned: PlannedService,
  ) {}

  async history(
    userId: string,
    options: { before?: Date; limit: number; query?: string },
  ): Promise<{ meals: Meal[]; nextBefore: string | null; objectives: Record<string, number> }> {
    const rows = await Effect.runPromise(
      this.db.query.meal.findMany({
        where: {
          userId,
          status: 'ANALYZED',
          ...(options.before === undefined ? {} : { eatenAt: { lt: options.before } }),
          ...(options.query === undefined
            ? {}
            : {
                OR: [
                  { title: { ilike: `%${options.query}%` } },
                  { items: { name: { ilike: `%${options.query}%` } } },
                ],
              }),
        },
        orderBy: { eatenAt: 'desc' },
        limit: options.limit + 1,
        with: { items: true, photos: true },
      }),
    );

    const page = rows.slice(0, options.limit);
    const meals = page.map(toDomainMeal);

    return {
      meals,
      nextBefore: rows.length > options.limit ? (page.at(-1)?.eatenAt.toISOString() ?? null) : null,
      // A day's total means nothing without the day's objective beside it.
      objectives: await this.objectivesFor(userId, meals),
    };
  }

  private async objectivesFor(userId: string, meals: Meal[]): Promise<Record<string, number>> {
    const profile = await Effect.runPromise(
      Effect.map(
        this.db.query.profile.findFirst({
          where: { userId },
          with: { user: { columns: { budgetAdjustKcal: true } } },
        }),
        (row) => row ?? null,
      ),
    );
    if (profile === null) return {};

    const timeZone = profile.timeZone;
    const dates = [...new Set(meals.map((meal) => dayKey(meal.eatenAt, timeZone)))];
    if (dates.length === 0) return {};
    const span = [...dates].sort();

    const [activity, weights, adjustments] = await Promise.all([
      // Each day also reads the fortnight before it, for its usual day.
      Effect.runPromise(
        this.db.query.activityDay.findMany({
          where: {
            userId,
            date: {
              gte: new Date(Date.parse(`${span[0]}T00:00:00.000Z`) - USUAL_WINDOW_DAYS * DAY_MS),
              lte: new Date(`${span[span.length - 1]}T00:00:00.000Z`),
            },
          },
          columns: { date: true, activeKcal: true },
        }),
      ),
      Effect.runPromise(
        this.db.query.weightEntry.findMany({
          where: { userId },
          orderBy: { measuredAt: 'asc' },
          columns: { measuredAt: true, kg: true },
        }),
      ),
      Effect.runPromise(
        this.db.query.budgetAdjustment.findMany({
          where: { userId },
          columns: { createdAt: true, deltaKcal: true, undoneAt: true },
        }),
      ),
    ]);
    const readings = activity.map((day) => ({
      date: day.date.toISOString().slice(0, 10),
      activeKcal: day.activeKcal,
    }));
    const byDate = new Map(readings.map((reading) => [reading.date, reading.activeKcal]));

    const now = new Date();
    return Object.fromEntries(
      dates.map((date) => {
        const end = dayWindow(date, timeZone).end;
        // A day still running reads the profile, as the day screen does.
        const weightKg =
          end >= now ? profile.weightKg : (weightAt(weights, end) ?? weights[0]?.kg ?? profile.weightKg);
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
    const profile = await Effect.runPromise(
      Effect.map(
        this.db.query.profile.findFirst({ where: { userId }, columns: { timeZone: true } }),
        (row) => row ?? null,
      ),
    );
    const date = new Date(`${dayKey(now, profile?.timeZone ?? 'Europe/Paris')}T00:00:00.000Z`);
    const value = LEVELS.indexOf(level);

    await Effect.runPromise(
      Effect.map(
        this.db
          .insert(tables.hungerDay)
          .values({ userId, date, level: value })
          .onConflictDoUpdate({
            target: [tables.hungerDay.userId, tables.hungerDay.date],
            set: { level: value },
          })
          .returning(),
        (rows) => requireRow(rows[0]),
      ),
    );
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
      await Effect.runPromise(this.db.insert(tables.fastedMoment).values(key).onConflictDoNothing());
    } else {
      await Effect.runPromise(
        this.db
          .delete(tables.fastedMoment)
          .where(
            and(
              eq(tables.fastedMoment.userId, key.userId),
              eq(tables.fastedMoment.date, key.date),
              eq(tables.fastedMoment.mealType, key.mealType),
            ),
          ),
      );
    }
  }

  async getDay(userId: string, date: string, now: Date = new Date()): Promise<DaySummary> {
    const profile = await Effect.runPromise(
      Effect.map(this.db.query.profile.findFirst({ where: { userId } }), (row) => row ?? null),
    );
    const timeZone = profile?.timeZone ?? 'Europe/Paris';

    // The fortnight review lives here: it costs one query on every other day,
    // and no screen has to remember to ask for it. Today only: reading back
    // through the journal must not move anything.
    const today = date === dayKey(now, timeZone);
    if (today) await this.adapt.review(userId, now);

    const { budgetAdjustKcal: current } = await Effect.runPromise(
      Effect.map(
        this.db.query.user.findFirst({ where: { id: userId }, columns: { budgetAdjustKcal: true } }),
        requireRow,
      ),
    );
    const { start: dayStart, end: dayEnd } = dayWindow(date, timeZone);

    // A past day keeps the body and the corrections it had; today, the
    // profile already holds the latest weighing.
    let adjust = current;
    let weightKg = profile?.weightKg ?? 0;
    if (!today && profile !== null && dayEnd < now) {
      const [adjustments, reading] = await Promise.all([
        Effect.runPromise(
          this.db.query.budgetAdjustment.findMany({
            where: { userId },
            columns: { createdAt: true, deltaKcal: true, undoneAt: true },
          }),
        ),
        Effect.runPromise(
          Effect.map(
            this.db.query.weightEntry.findFirst({
              where: { userId, measuredAt: { lte: dayEnd } },
              orderBy: { measuredAt: 'desc' },
              columns: { kg: true },
            }),
            (row) => row ?? null,
          ),
        ),
      ]);
      adjust = adjustAt(adjustments, dayEnd, current);
      weightKg = reading?.kg ?? weightKg;
    }

    const [readings, meals, hungerRow, planned, fasted] = await Promise.all([
      // Activity days are keyed by the calendar date the phone read them under;
      // the fortnight before is the usual day the objective starts from.
      Effect.runPromise(
        this.db.query.activityDay.findMany({
          where: {
            userId,
            date: {
              gte: new Date(Date.parse(`${date}T00:00:00.000Z`) - USUAL_WINDOW_DAYS * DAY_MS),
              lte: new Date(`${date}T00:00:00.000Z`),
            },
          },
          columns: { date: true, activeKcal: true, steps: true },
        }),
      ),
      Effect.runPromise(
        this.db.query.meal.findMany({
          where: { userId, eatenAt: { gte: dayStart, lte: dayEnd } },
          orderBy: { eatenAt: 'asc' },
          with: { items: true, photos: true },
        }),
      ),
      Effect.runPromise(
        Effect.map(
          this.db.query.hungerDay.findFirst({
            where: { userId: { eq: userId }, date: { eq: new Date(`${date}T00:00:00.000Z`) } },
            columns: { level: true },
          }),
          (row) => row ?? null,
        ),
      ),
      this.planned.list(userId, date, date),
      Effect.runPromise(
        this.db.query.fastedMoment.findMany({
          where: { userId, date: { eq: new Date(`${date}T00:00:00.000Z`) } },
          columns: { mealType: true },
        }),
      ),
    ]);

    const activity = readings.find((reading) => reading.date.toISOString().slice(0, 10) === date) ?? null;
    const usual = usualActivity(
      readings.map((reading) => ({
        date: reading.date.toISOString().slice(0, 10),
        activeKcal: reading.activeKcal,
      })),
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

function bodyOf(profile: { sex: string; birthYear: number; heightCm: number; weightKg: number }, now: Date) {
  return {
    sex: profile.sex.toLowerCase() as Sex,
    ageYears: ageFromBirthYear(profile.birthYear, now),
    heightCm: profile.heightCm,
    weightKg: profile.weightKg,
  };
}
