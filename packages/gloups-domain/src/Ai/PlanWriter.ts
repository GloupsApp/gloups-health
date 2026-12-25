import * as Context from 'effect/Context';
import type * as Stream from 'effect/Stream';

import type { BatchMomentTarget, BatchPlan, BatchRecipe } from '../rules/batch.ts';
import type { Kitchen } from '../rules/kitchen.ts';
import type { MealType } from '../rules/meal.ts';
import type { SlotTarget } from '../rules/slot-target.ts';
import type { Caller } from './Caller.ts';
import type { AiFailure } from './Failure.ts';
import type { MealIdea, WeekMeal } from './MealIdea.ts';
import type { Written } from './Written.ts';

/** A moment to fill, and what its meal should bring. */
export interface PlanSlot {
  /** YYYY-MM-DD. */
  readonly date: string;
  readonly mealType: MealType;
  readonly target: SlotTarget;
}

interface Brief extends Caller {
  readonly kitchen: Kitchen;
  /**
   * What not to serve again: the dishes eaten over the last 14 days or planned
   * for the 7 ahead, each once, 25 at most.
   */
  readonly recentTitles: readonly string[];
}

export interface IdeasBrief extends Brief, PlanSlot {}

export interface WeekBrief extends Brief {
  /** A `WeekMeal` names its slot by its place here. */
  readonly slots: readonly PlanSlot[];
}

export interface BatchBrief extends Brief {
  readonly cookDate: string;
  readonly moments: readonly BatchMomentTarget[];
  readonly minutes: number;
  /** Everyone the session cooks for. */
  readonly people: number;
  /** Boxes filled raw or half done, and cooked in the box on the day. */
  readonly inBox: boolean;
  /** Given a dish to swap, only that dish is written. The index must name one of the plan. */
  readonly swap?: { readonly index: number; readonly plan: BatchPlan };
}

/** Writes meals to come, each handed over as soon as it is complete. */
export class PlanWriter extends Context.Service<
  PlanWriter,
  {
    ideas(brief: IdeasBrief): Stream.Stream<Written<MealIdea, readonly MealIdea[]>, AiFailure>;
    week(brief: WeekBrief): Stream.Stream<Written<WeekMeal, readonly WeekMeal[]>, AiFailure>;
    /** An answer without a dish is unreadable: `Done` holds one at least. */
    batch(brief: BatchBrief): Stream.Stream<Written<BatchRecipe, BatchPlan>, AiFailure>;
  }
>()('@gloups/domain/Ai/PlanWriter') {}
