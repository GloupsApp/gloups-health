import * as Arr from 'effect/Array';
import * as Num from 'effect/Number';
import * as Schema from 'effect/Schema';
import { nonNegative, nonNegativeInt, list, withDefault } from './schema';
import { mealSchema, mealTypeSchema, type Meal, type MealType } from './meal';
import { plannedMealSchema, type PlannedMeal } from './planned';

/** The only question a scale cannot answer: was the day liveable. */
export const hungerLevelSchema = Schema.Literals(['ok', 'hungry', 'veryHungry']);
export type HungerLevel = typeof hungerLevelSchema.Type;

export const macroTargetsSchema = Schema.Struct({
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative,
});

export const daySummarySchema = Schema.Struct({
  budgetKcal: Schema.Int,
  baseBudgetKcal: Schema.Int,
  activeKcal: Schema.Int,
  /** What a device has recorded, counted or not: only a day above the profile counts it. */
  activeDoneKcal: withDefault(Schema.Int, 0),
  /** The three figures the objective is made of, so it can be read as an addition. */
  restingKcal: withDefault(Schema.Int, 0),
  movingKcal: withDefault(Schema.Int, 0),
  /** The ordinary day's movement: movingKcal above it is the watch's share. */
  usualMovingKcal: withDefault(Schema.Int, 0),
  usualSource: withDefault(Schema.Literals(['watch', 'profile']), 'profile'),
  /** Today, how much more the watch must record before the objective rises. */
  untilRaiseKcal: withDefault(Schema.Int, 0),
  /** The fortnight the usual day is read from, days off the wrist marked. */
  recentActivity: withDefault(list(Schema.Struct({ date: Schema.String, activeKcal: Schema.Finite, worn: Schema.Boolean })), []),
  deltaKcal: withDefault(Schema.Int, 0),
  /** What the fortnight reviews have added or taken off, on top of the formula. */
  adjustKcal: withDefault(Schema.Int, 0),
  /** Set on the day a review moved the objective, until the notice is seen. */
  adjustment: withDefault(Schema.NullOr(Schema.Struct({
      id: Schema.optionalKey(Schema.String),
      daysLogged: Schema.optionalKey(Schema.Finite),
      weighIns: Schema.optionalKey(Schema.Finite),
      deltaKcal: Schema.Int,
      budgetKcal: Schema.Int,
      observedKgPerWeek: Schema.Finite,
      askedKgPerWeek: Schema.Finite,
      hungryDays: Schema.Int,
      verdict: Schema.Literals(['adjusted', 'held', 'strained', 'under_floor']),
    })), null),
  /** What is planned for the rest of the day, and what it would add. */
  planned: withDefault(list(plannedMealSchema), []),
  plannedKcal: withDefault(Schema.Int, 0),
  /** Tonight's answer, once given. */
  hunger: withDefault(Schema.NullOr(hungerLevelSchema), null),
  /** The meals said to have been skipped today, a fast rather than a gap. */
  fasted: withDefault(list(mealTypeSchema), []),
  /** True in the evening, while the day has not been answered for. */
  asksHunger: withDefault(Schema.Boolean, false),
  steps: nonNegativeInt,
  /** Whether the day was measured by a device or estimated from the profile. */
  objectiveSource: Schema.Literals(['measured', 'estimated']),
  consumedKcal: Schema.Int,
  remainingKcal: Schema.Int,
  protein: Schema.Struct({ consumedG: Schema.Finite, targetG: Schema.Finite }),
  carb: Schema.Struct({ consumedG: Schema.Finite, targetG: Schema.Finite }),
  fat: Schema.Struct({ consumedG: Schema.Finite, targetG: Schema.Finite }),
  fiber: Schema.Struct({ consumedG: Schema.Finite, targetG: Schema.Finite }),
  /** Grams of ethanol and the calories they carry; no target, only a fact. */
  alcoholG: nonNegative,
  pendingCount: nonNegativeInt,
  meals: list(mealSchema),
});

export type MacroTargets = typeof macroTargetsSchema.Type;
export type DaySummary = typeof daySummarySchema.Type;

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
  const counted = Arr.filter(input.meals, (meal) => meal.status === 'analyzed');
  // To the tenth, so 0.1 g and 0.2 g read 0.3 g and not float dust.
  const sum = (pick: (meal: Meal) => number) =>
    Num.round(Num.sumAll(Arr.map(counted, pick)), 1);

  const budgetKcal = input.baseBudgetKcal + input.activeKcal;
  const consumedKcal = sum((meal) => meal.totalKcal);
  // A plan already eaten is a meal like any other: it must not be counted twice.
  const waiting = Arr.filter(input.planned, (meal) => meal.doneMealId === null);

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
    plannedKcal: Num.sumAll(Arr.map(waiting, (meal) => meal.totalKcal)),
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
    pendingCount: Arr.filter(input.meals, (meal) => meal.status === 'pending').length,
    meals: input.meals,
  };
}
