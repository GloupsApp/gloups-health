import { z } from 'zod';
import { mealSchema, mealTypeSchema, type Meal, type MealType } from './meal';
import { plannedMealSchema, type PlannedMeal } from './planned';

/** The only question a scale cannot answer: was the day liveable. */
export const hungerLevelSchema = z.enum(['ok', 'hungry', 'veryHungry']);
export type HungerLevel = z.infer<typeof hungerLevelSchema>;

export const macroTargetsSchema = z.object({
  proteinG: z.number().nonnegative(),
  carbG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  fiberG: z.number().nonnegative(),
});

export const daySummarySchema = z.object({
  budgetKcal: z.number().int(),
  baseBudgetKcal: z.number().int(),
  activeKcal: z.number().int(),
  /** What a device has recorded, counted or not: only a day above the profile counts it. */
  activeDoneKcal: z.number().int().default(0),
  /** The three figures the objective is made of, so it can be read as an addition. */
  restingKcal: z.number().int().default(0),
  movingKcal: z.number().int().default(0),
  /** The ordinary day's movement: movingKcal above it is the watch's share. */
  usualMovingKcal: z.number().int().default(0),
  usualSource: z.enum(['watch', 'profile']).default('profile'),
  /** Today, how much more the watch must record before the objective rises. */
  untilRaiseKcal: z.number().int().default(0),
  /** The fortnight the usual day is read from, days off the wrist marked. */
  recentActivity: z
    .array(z.object({ date: z.string(), activeKcal: z.number(), worn: z.boolean() }))
    .default([]),
  deltaKcal: z.number().int().default(0),
  /** What the fortnight reviews have added or taken off, on top of the formula. */
  adjustKcal: z.number().int().default(0),
  /** Set on the day a review moved the objective, until the notice is seen. */
  adjustment: z
    .object({
      deltaKcal: z.number().int(),
      budgetKcal: z.number().int(),
      observedKgPerWeek: z.number(),
      askedKgPerWeek: z.number(),
      hungryDays: z.number().int(),
      verdict: z.enum(['adjusted', 'held', 'strained', 'under_floor']),
    })
    .nullable()
    .default(null),
  /** What is planned for the rest of the day, and what it would add. */
  planned: z.array(plannedMealSchema).default([]),
  plannedKcal: z.number().int().default(0),
  /** Tonight's answer, once given. */
  hunger: hungerLevelSchema.nullable().default(null),
  /** The meals said to have been skipped today, a fast rather than a gap. */
  fasted: z.array(mealTypeSchema).default([]),
  /** True in the evening, while the day has not been answered for. */
  asksHunger: z.boolean().default(false),
  steps: z.number().int().nonnegative(),
  /** Whether the day was measured by a device or estimated from the profile. */
  objectiveSource: z.enum(['measured', 'estimated']),
  consumedKcal: z.number().int(),
  remainingKcal: z.number().int(),
  protein: z.object({ consumedG: z.number(), targetG: z.number() }),
  carb: z.object({ consumedG: z.number(), targetG: z.number() }),
  fat: z.object({ consumedG: z.number(), targetG: z.number() }),
  fiber: z.object({ consumedG: z.number(), targetG: z.number() }),
  /** Grams of ethanol and the calories they carry; no target, only a fact. */
  alcoholG: z.number().nonnegative(),
  pendingCount: z.number().int().nonnegative(),
  meals: z.array(mealSchema),
});

export type MacroTargets = z.infer<typeof macroTargetsSchema>;
export type DaySummary = z.infer<typeof daySummarySchema>;

export interface DayInput {
  baseBudgetKcal: number;
  activeKcal: number;
  activeDoneKcal: number;
  restingKcal: number;
  movingKcal: number;
  usualMovingKcal: number;
  usualSource: 'watch' | 'profile';
  untilRaiseKcal: number;
  recentActivity: DaySummary['recentActivity'];
  deltaKcal: number;
  adjustKcal: number;
  adjustment: DaySummary['adjustment'];
  hunger: HungerLevel | null;
  asksHunger: boolean;
  steps: number;
  objectiveSource: 'measured' | 'estimated';
  targets: MacroTargets;
  meals: Meal[];
  planned: PlannedMeal[];
  fasted: MealType[];
}

export function summariseDay(input: DayInput): DaySummary {
  const counted = input.meals.filter((meal) => meal.status === 'analyzed');
  // To the tenth, so 0.1 g and 0.2 g read 0.3 g and not float dust.
  const sum = (pick: (meal: Meal) => number) =>
    Math.round(counted.reduce((total, meal) => total + pick(meal), 0) * 10) / 10;

  const budgetKcal = input.baseBudgetKcal + input.activeKcal;
  const consumedKcal = sum((meal) => meal.totalKcal);
  // A plan already eaten is a meal like any other: it must not be counted twice.
  const waiting = input.planned.filter((meal) => meal.doneMealId === null);

  return {
    budgetKcal,
    baseBudgetKcal: input.baseBudgetKcal,
    activeKcal: input.activeKcal,
    activeDoneKcal: input.activeDoneKcal,
    restingKcal: input.restingKcal,
    movingKcal: input.movingKcal,
    usualMovingKcal: input.usualMovingKcal,
    usualSource: input.usualSource,
    untilRaiseKcal: input.untilRaiseKcal,
    recentActivity: input.recentActivity,
    deltaKcal: input.deltaKcal,
    adjustKcal: input.adjustKcal,
    adjustment: input.adjustment,
    planned: waiting,
    plannedKcal: waiting.reduce((total, meal) => total + meal.totalKcal, 0),
    hunger: input.hunger,
    fasted: input.fasted,
    asksHunger: input.asksHunger,
    steps: input.steps,
    objectiveSource: input.objectiveSource,
    consumedKcal,
    remainingKcal: budgetKcal - consumedKcal,
    protein: { consumedG: sum((m) => m.proteinG), targetG: input.targets.proteinG },
    carb: { consumedG: sum((m) => m.carbG), targetG: input.targets.carbG },
    fat: { consumedG: sum((m) => m.fatG), targetG: input.targets.fatG },
    fiber: { consumedG: sum((m) => m.fiberG), targetG: input.targets.fiberG },
    alcoholG: sum((m) => m.alcoholG),
    pendingCount: input.meals.filter((meal) => meal.status === 'pending').length,
    meals: input.meals,
  };
}
