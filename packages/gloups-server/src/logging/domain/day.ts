import {
  ageFromBirthYear,
  computeBasalMetabolicRate,
  computeDayObjective,
  dayKey,
  dayWindow,
  macroTargets,
  summariseDay,
  usualActivity,
  type ActivityLevel,
  type DaySummary,
  type Goal,
  type HungerLevel,
  type Meal,
  type MealType,
  type PlannedMeal,
  type Sex,
} from '@gloups/contracts';
import { adjustAt, weightAt } from '../../shared/domain/body-history';
import { localHour } from '../../shared/domain/local-hour';

/** Stored as a number, spoken as a word. */
const LEVELS: HungerLevel[] = ['ok', 'hungry', 'veryHungry'];
/** Before this, the evening has not happened yet. */
const EVENING_HOUR = 19;

/** Used until the user has been through onboarding. */
const FALLBACK_BUDGET_KCAL = 2000;
const FALLBACK_TARGETS = { proteinG: 100, carbG: 250, fatG: 70, fiberG: 30 };

export interface DayProfile {
  readonly sex: string;
  readonly birthYear: number;
  readonly heightCm: number;
  readonly weightKg: number;
  readonly activityLevel: string;
  readonly goal: string;
  readonly rateKgPerWeek: number;
  readonly targetWeightKg: number | null;
  readonly timeZone: string;
}

export interface ActivityReading {
  readonly date: Date;
  readonly activeKcal: number;
  readonly steps?: number;
}

/** What one day holds, with the fortnight of activity before it. */
export interface DayRecord {
  readonly readings: ActivityReading[];
  readonly meals: Meal[];
  readonly hunger: number | undefined;
  readonly fasted: string[];
  readonly planned: PlannedMeal[];
}

export interface DayInput {
  readonly date: string;
  readonly today: boolean;
  readonly profile: DayProfile | undefined;
  readonly timeZone: string;
  readonly weightKg: number;
  readonly adjust: number;
  readonly record: DayRecord;
  readonly adjustment: Parameters<typeof summariseDay>[0]['adjustment'];
  readonly now: Date;
}

export function hungerValue(level: HungerLevel): number {
  return LEVELS.indexOf(level);
}

function bodyOf(profile: { sex: string; birthYear: number; heightCm: number; weightKg: number }, now: Date) {
  return {
    sex: profile.sex.toLowerCase() as Sex,
    ageYears: ageFromBirthYear(profile.birthYear, now),
    heightCm: profile.heightCm,
    weightKg: profile.weightKg,
  };
}

/** The whole day as the screen shows it. */
export function daySummary(input: DayInput): DaySummary {
  const { date, today, profile, timeZone, weightKg, adjust, now } = input;
  const { readings, meals, planned, fasted } = input.record;
  const hungerRow = input.record.hunger === undefined ? undefined : { level: input.record.hunger };

  const activity = readings.find((reading) => reading.date.toISOString().slice(0, 10) === date) ?? null;
  const usual = usualActivity(
    readings.map((reading) => ({
      date: reading.date.toISOString().slice(0, 10),
      activeKcal: reading.activeKcal,
    })),
    date,
  );
  const objective =
    profile === undefined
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
            'measured' | 'estimated',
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
    adjustment: input.adjustment,
    hunger: hungerRow === undefined ? null : LEVELS[hungerRow.level],
    fasted: fasted.map((one) => one.toLowerCase() as MealType),
    // Asked in the evening, when the day can be judged and the phone is in
    // hand anyway. Never twice, never on a day already answered for.
    asksHunger: today && hungerRow === undefined && localHour(now, timeZone) >= EVENING_HOUR,
    steps: activity?.steps ?? 0,
    objectiveSource: objective.source,
    targets:
      profile === undefined
        ? FALLBACK_TARGETS
        : macroTargets(
            objective.baseKcal + objective.activeKcal,
            bodyOf({ ...profile, weightKg }, now),
            profile.targetWeightKg,
          ),
    meals,
    planned,
  });
}

export interface HistoryProfile extends DayProfile {
  readonly budgetAdjustKcal: number;
}

export interface HistoryRecord {
  readonly activity: { date: Date; activeKcal: number }[];
  readonly weights: { measuredAt: Date; kg: number }[];
  readonly adjustments: { createdAt: Date; deltaKcal: number; undoneAt: Date | null }[];
}

/** The dates these meals fall on, for the person's clock. */
export function mealDates(meals: readonly Meal[], timeZone: string): string[] {
  return [...new Set(meals.map((meal) => dayKey(meal.eatenAt, timeZone)))];
}

/** What each of these days asked of the person, so a day's total has its objective beside it. */
export function dayObjectives(
  profile: HistoryProfile,
  record: HistoryRecord,
  dates: readonly string[],
  now: Date,
): Record<string, number> {
  const { weights, adjustments } = record;
  const timeZone = profile.timeZone;
  const readings = record.activity.map((day) => ({
    date: day.date.toISOString().slice(0, 10),
    activeKcal: day.activeKcal,
  }));
  const byDate = new Map(readings.map((reading) => [reading.date, reading.activeKcal]));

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
        adjustKcal: adjustAt(adjustments, end, profile.budgetAdjustKcal),
        measuredKcal: byDate.get(date) ?? null,
        usualMovingKcal: usualActivity(readings, date).usualKcal,
      });
      return [date, objective.baseKcal + objective.activeKcal];
    }),
  );
}
