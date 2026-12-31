import * as Context from 'effect/Context';
import * as Schema from 'effect/Schema';
import type * as Stream from 'effect/Stream';

import type { BodyFacts } from '../rules/body.ts';
import type { DaySummary } from '../rules/day.ts';
import type { Kitchen } from '../rules/kitchen.ts';
import type { Lever } from '../rules/lever.ts';
import type { MealType } from '../rules/meal.ts';
import type { Goal } from '../rules/nutrition.ts';
import type { Progress } from '../rules/progress.ts';
import type { Caller } from './Caller.ts';
import type { CoachActions, CoachMeal } from './CoachActions.ts';
import type { AiFailure } from './Failure.ts';
import type { PersonalRecord } from './MealReader.ts';

/** What the coach can be at, for the screen to say so. */
export const CoachTool = Schema.Literals([
  'log_meal',
  'fix_meal',
  'remove_meal',
  'show_plate',
  'set_lever',
  'read_days',
  'read_weights',
]);
export type CoachTool = typeof CoachTool.Type;

/** A plate the coach portions out: what goes on it, and how much of each, as the person reads it. */
export const CoachPlate = Schema.Struct({
  /** "Ton dîner", "Ton déjeuner". */
  title: Schema.String,
  items: Schema.Array(Schema.Struct({ name: Schema.String, quantity: Schema.String })),
  totalKcal: Schema.Int,
  proteinG: Schema.Int,
});
export type CoachPlate = typeof CoachPlate.Type;

export interface PastMessage {
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly meals: readonly CoachMeal[];
}

/** Where the person stands, as data: the coach words it. */
export interface CoachSituation {
  readonly now: number;
  /** `maintain` when they have no profile. */
  readonly goal: Goal;
  /** Today, on their clock. */
  readonly day: DaySummary;
  readonly progress: Progress;
  /** The last 24 months, oldest first. */
  readonly weighIns: BodyFacts['weighIns'];
  readonly kitchen: Kitchen;
  /** The latest, this week's or an older one. */
  readonly lever: Lever | null;
  readonly skippedMoments: readonly MealType[];
  readonly expecting: boolean;
  /** Its time zone is the one everything here is read on. */
  readonly record: PersonalRecord;
}

export interface CoachRequest extends Caller {
  readonly question: string;
  /** The latest 10 messages, newest first. */
  readonly thread: readonly PastMessage[];
  readonly situation: CoachSituation;
}

export type CoachEvent =
  /** What was said before a tool is not the answer. */
  | { readonly _tag: 'Restarted' }
  /** The words since the last ones, joined over 200 ms. */
  | { readonly _tag: 'Wrote'; readonly text: string }
  | { readonly _tag: 'Working'; readonly tool: CoachTool }
  /** The whole answer, which ends the stream. */
  | {
      readonly _tag: 'Answered';
      readonly text: string;
      readonly meals: readonly CoachMeal[];
      /** Set when this turn chose the week's lever. */
      readonly lever: Lever | null;
      /** Set when this turn portioned out a plate. */
      readonly plate: CoachPlate | null;
    };

export class CoachVoice extends Context.Service<
  CoachVoice,
  {
    /** Interrupting it stops the coach where it is. */
    answer(request: CoachRequest): Stream.Stream<CoachEvent, AiFailure, CoachActions>;
  }
>()('@gloups/domain/Ai/CoachVoice') {}
