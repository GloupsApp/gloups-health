import * as Context from 'effect/Context';
import type * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import type { BodyFacts } from '../rules/body.ts';
import type { Lever } from '../rules/lever.ts';
import type { DayPoint } from '../rules/progress.ts';

/** A meal the coach touched, kept with its answer so the thread can show it. */
export const CoachMeal = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  totalKcal: Schema.Finite,
  action: Schema.Literals(['logged', 'fixed', 'removed']),
});
export type CoachMeal = typeof CoachMeal.Type;

/** A gesture that was not made, and why, in a closed list: the coach words it. */
export class ActionRefused extends Schema.TaggedError<ActionRefused, { readonly brand: unique symbol }>()(
  'ActionRefused',
  { reason: Schema.Literals(['quota_exhausted', 'meal_not_found', 'meal_changed', 'no_food', 'failed']) },
) {}

/**
 * What the coach can do to the journal and read of it. The domain implements
 * it as the person who asked. `callId` names one gesture of the turn: the same
 * one asked again acts once.
 */
export class CoachActions extends Context.Service<
  CoachActions,
  {
    logMeal(
      meal: {
        readonly description: string;
        /** 0 or nothing for today. */
        readonly daysAgo?: number;
        /** On their clock, HH:mm. */
        readonly time?: string;
      },
      callId: string,
    ): Effect.Effect<CoachMeal, ActionRefused>;
    /** Without a meal named, the one eaten last. */
    fixMeal(
      fix: { readonly correction: string; readonly mealId?: string },
      callId: string,
    ): Effect.Effect<CoachMeal, ActionRefused>;
    /** Without a meal named, the one eaten last. */
    removeMeal(meal: { readonly mealId?: string }, callId: string): Effect.Effect<CoachMeal, ActionRefused>;
    /** For this week, in place of the one it had. */
    setLever(lever: Pick<Lever, 'title' | 'kind' | 'target'>, callId: string): Effect.Effect<Lever>;
    /** The last days, today last. */
    readDays(days: number): Effect.Effect<readonly DayPoint[]>;
    /** The readings of the last weeks, oldest first. */
    readWeights(weeks: number): Effect.Effect<BodyFacts['weighIns']>;
  }
>()('@gloups/domain/Ai/CoachActions') {}
