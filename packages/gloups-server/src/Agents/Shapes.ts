import { list, nonNegative, nonNegativeInt, positive, positiveInt, text, withDefault } from '@gloups/domain/Ai/limits';
import { MealSource, MealType } from '@gloups/domain/rules/meal';
import { Schema } from 'effect';

/*
 * What the tools take and answer. Agents were built on these, field for field,
 * so they stay as they are whatever the journal becomes.
 */

/** Published without a type from the start: an ISO 8601 date and time. */
const instant = Schema.Unknown;

/** Null when left out. */
function orNull<S extends Schema.Top>(schema: S) {
  return schema.pipe(Schema.NullOr, withDefault(null));
}

/** Empty when left out. */
function orEmpty<Item extends Schema.Top>(item: Item) {
  return item.pipe(list, withDefault([]));
}

const macros = { proteinG: nonNegative, carbG: nonNegative, fatG: nonNegative };

/** What a food brings. */
const figures = {
  kcal: nonNegativeInt,
  ...macros,
  fiberG: withDefault(nonNegative, 0),
  /** Ethanol, the fourth thing that carries calories and no macro explains. */
  alcoholG: withDefault(nonNegative, 0),
};

/** The same portion in grams, null when nothing weighed it. */
const grams = orNull(nonNegative);
/** Fat, oil or butter assumed from the cooking rather than seen. */
const hidden = withDefault(Schema.Boolean, false);

/** A food an agent logs. */
export const AgentFood = Schema.Struct({
  name: text(1, 80),
  quantity: positive,
  unit: text(1, 24),
  grams,
  hidden,
  ...figures,
});
export type AgentFood = typeof AgentFood.Type;

const Item = Schema.Struct({
  id: Schema.String,
  name: text(1),
  quantity: positive,
  unit: text(1),
  grams,
  hidden,
  ...figures,
  alternatives: orEmpty(Schema.Struct({ name: text(1, 80), ...figures, fiberG: nonNegative })),
  confidence: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  photoId: orNull(Schema.String),
});

export const AgentMeal = Schema.Struct({
  id: Schema.String,
  eatenAt: instant,
  mealType: MealType,
  source: MealSource,
  status: Schema.Literals(['pending', 'analyzed', 'failed']),
  title: Schema.String,
  hasPhoto: withDefault(Schema.Boolean, false),
  /** Every photo of the occasion, oldest first. */
  photos: orEmpty(Schema.Struct({ id: Schema.String, takenAt: instant })),
  totalKcal: nonNegativeInt,
  kcalLow: nonNegativeInt,
  kcalHigh: nonNegativeInt,
  ...macros,
  fiberG: figures.fiberG,
  alcoholG: figures.alcoholG,
  /** Null when nothing was estimated: a barcode carries declared values. */
  model: orNull(Schema.String),
  /** What a photo's portions were judged against. */
  scale: orNull(Schema.String),
  scaleFactor: withDefault(positive, 1),
  /** How much of it was eaten, 1 until told otherwise. */
  eatenShare: withDefault(Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(1)), 1),
  items: list(Item),
});
export type AgentMeal = typeof AgentMeal.Type;

const Plan = Schema.Struct({
  id: Schema.String,
  /** The calendar day it is planned for, YYYY-MM-DD. */
  date: Schema.String,
  mealType: MealType,
  title: Schema.String,
  totalKcal: nonNegativeInt,
  ...macros,
  fiberG: nonNegative,
  minutes: orNull(positiveInt),
  ingredients: orEmpty(
    Schema.Struct({ name: text(1), quantity: orNull(Schema.String), alternative: orNull(Schema.String) }),
  ),
  description: orNull(Schema.String),
  steps: orEmpty(Schema.String),
  /** The meal it became, once eaten. */
  doneMealId: orNull(Schema.String),
  /** Set when it is a box from a batch session. */
  batchId: orNull(Schema.String),
  note: orNull(Schema.String),
});

const none = withDefault(Schema.Int, 0);
const macro = Schema.Struct({ consumedG: Schema.Finite, targetG: Schema.Finite });

export const AgentDay = Schema.Struct({
  budgetKcal: Schema.Int,
  baseBudgetKcal: Schema.Int,
  activeKcal: Schema.Int,
  activeDoneKcal: none,
  restingKcal: none,
  movingKcal: none,
  usualMovingKcal: none,
  usualSource: withDefault(Schema.Literals(['watch', 'profile']), 'profile'),
  untilRaiseKcal: none,
  recentActivity: orEmpty(
    Schema.Struct({ date: Schema.String, activeKcal: Schema.Finite, worn: Schema.Boolean }),
  ),
  deltaKcal: none,
  adjustKcal: none,
  adjustment: orNull(
    Schema.Struct({
      id: Schema.optionalKey(Schema.String),
      daysLogged: Schema.optionalKey(Schema.Finite),
      weighIns: Schema.optionalKey(Schema.Finite),
      deltaKcal: Schema.Int,
      budgetKcal: Schema.Int,
      observedKgPerWeek: Schema.Finite,
      askedKgPerWeek: Schema.Finite,
      hungryDays: Schema.Int,
      verdict: Schema.Literals(['adjusted', 'held', 'strained', 'under_floor']),
    }),
  ),
  planned: orEmpty(Plan),
  plannedKcal: none,
  hunger: orNull(Schema.Literals(['ok', 'hungry', 'veryHungry'])),
  /** The meals said to have been skipped today, a fast rather than a gap. */
  fasted: orEmpty(MealType),
  asksHunger: withDefault(Schema.Boolean, false),
  steps: nonNegativeInt,
  objectiveSource: Schema.Literals(['measured', 'estimated']),
  consumedKcal: Schema.Int,
  remainingKcal: Schema.Int,
  protein: macro,
  carb: macro,
  fat: macro,
  fiber: macro,
  alcoholG: nonNegative,
  pendingCount: nonNegativeInt,
  meals: list(AgentMeal),
});
export type AgentDay = typeof AgentDay.Type;
