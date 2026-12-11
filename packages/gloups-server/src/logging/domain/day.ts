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
import { Array as Arr, Option, Record as Rec, String as Str } from 'effect';
import { dual } from 'effect/Function';
import { adjustAt, weightAt } from '../../shared/domain/body-history';
import { localHour } from '../../shared/domain/local-hour';

/** Stored as a number, spoken as a word. */
const LEVELS: HungerLevel[] = ['ok', 'hungry', 'veryHungry'];
/** From this hour the day is asked about even when its last meal is not in. */
const LATE_HOUR = 21;
/** The main moments, latest first: the day's last meal is the first one not gone without. */
const LAST_FIRST: MealType[] = ['dinner', 'lunch', 'breakfast'];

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
  readonly skippedMoments: string[] | null;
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
    sex: profile.sex as Sex,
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
  const goneWithout = [...(profile?.skippedMoments ?? []), ...fasted];
  const lastMoment = Option.getOrUndefined(Arr.findFirst(LAST_FIRST, (moment) => !goneWithout.includes(moment)));

  const activity = Option.getOrNull(
    Arr.findFirst(readings, (reading) => Str.slice(reading.date.toISOString(), 0, 10) === date),
  );
  const usual = usualActivity(
    Arr.map(readings, (reading) => ({
      date: Str.slice(reading.date.toISOString(), 0, 10),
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
          sex: profile.sex as Sex,
          basalMetabolicRate: computeBasalMetabolicRate(bodyOf({ ...profile, weightKg }, now)),
          activityLevel: profile.activityLevel as ActivityLevel,
          goal: profile.goal as Goal,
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
    fasted: Arr.map(fasted, (one) => one as MealType),
    // Asked once the day's last meal is in, when the day can be judged and
    // the phone is in hand anyway, or late in the evening whatever was noted.
    // Never twice, never on a day already answered for.
    asksHunger:
      today &&
      hungerRow === undefined &&
      (Arr.some(meals, (meal) => meal.status !== 'failed' && meal.mealType === lastMoment) ||
        localHour(now, timeZone) >= LATE_HOUR),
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
export const mealDates: {
  (timeZone: string): (meals: readonly Meal[]) => string[];
  (meals: readonly Meal[], timeZone: string): string[];
} = dual(2, (meals: readonly Meal[], timeZone: string): string[] => [
  ...new Set(Arr.map(meals, (meal) => dayKey(meal.eatenAt, timeZone))),
]);

/** What each of these days asked of the person, so a day's total has its objective beside it. */
export const dayObjectives: {
  (record: HistoryRecord, dates: readonly string[], now: Date): (profile: HistoryProfile) => Record<string, number>;
  (profile: HistoryProfile, record: HistoryRecord, dates: readonly string[], now: Date): Record<string, number>;
} = dual(4, (profile: HistoryProfile, record: HistoryRecord, dates: readonly string[], now: Date) => {
  const { weights, adjustments } = record;
  const timeZone = profile.timeZone;
  const readings = Arr.map(record.activity, (day) => ({
    date: Str.slice(day.date.toISOString(), 0, 10),
    activeKcal: day.activeKcal,
  }));
  const byDate = new Map(Arr.map(readings, (reading) => [reading.date, reading.activeKcal] as const));

  return Rec.fromEntries(
    Arr.map(dates, (date) => {
      const end = dayWindow(date, timeZone).end;
      // A day still running reads the profile, as the day screen does.
      const weightKg =
        end >= now ? profile.weightKg : (weightAt(weights, end) ?? weights[0]?.kg ?? profile.weightKg);
      const objective = computeDayObjective({
        sex: profile.sex as Sex,
        basalMetabolicRate: computeBasalMetabolicRate(bodyOf({ ...profile, weightKg }, now)),
        activityLevel: profile.activityLevel as ActivityLevel,
        goal: profile.goal as Goal,
        rateKgPerWeek: profile.rateKgPerWeek,
        adjustKcal: adjustAt(adjustments, end, profile.budgetAdjustKcal),
        measuredKcal: byDate.get(date) ?? null,
        usualMovingKcal: usualActivity(readings, date).usualKcal,
      });
      return [date, objective.baseKcal + objective.activeKcal] as const;
    }),
  );
});
