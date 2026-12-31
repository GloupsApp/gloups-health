import * as Context from 'effect/Context';
import type * as Effect from 'effect/Effect';

import type { DaySummary } from '../rules/day.ts';
import type { Food } from '../rules/meal.ts';
import type { Goal } from '../rules/nutrition.ts';
import type { Caller } from './Caller.ts';
import type { Tip } from './TipAnswer.ts';

export interface TipBrief extends Caller {
  /** `maintain` when they have no profile. */
  readonly goal: Goal;
  readonly title: string;
  readonly totalKcal: number;
  /** The lines a tip may name, counted from 1. Fat still being asked about stays out. */
  readonly lines: readonly Food[];
  /** The day it was eaten on, this meal counted. */
  readonly day: DaySummary;
}

/** Says what could make a meal just logged lighter. */
export class TipWriter extends Context.Service<
  TipWriter,
  {
    /** Empty when nothing is worth saying, and on any failure: a tip is never owed. */
    write(brief: TipBrief): Effect.Effect<readonly Tip[]>;
  }
>()('@gloups/domain/Ai/TipWriter') {}
