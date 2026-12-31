import type { HungerLevel } from './day.ts';
import type { MealType } from './meal.ts';

/** A meal in one line: its figures, not its foods. */
export interface JournalMeal {
  readonly eatenAt: number;
  readonly mealType: MealType;
  readonly totalKcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
}

/** A past day as the journal lists it. */
export interface JournalDay {
  /** The calendar day it was lived on: travel never moves a meal to another. */
  readonly date: string;
  readonly meals: readonly JournalMeal[];
  readonly hunger: HungerLevel | null;
  readonly fasted: readonly MealType[];
}
