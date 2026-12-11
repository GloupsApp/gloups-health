import type { BatchAnswer, BatchRecipe, Kitchen } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import type { BatchMomentTarget } from '../domain/batch';

export interface BatchBrief {
  readonly userId: UserId;
  readonly cookDate: string;
  readonly moments: BatchMomentTarget[];
  readonly minutes: number;
  readonly people: number;
  readonly inBox: boolean;
  readonly kitchen: Kitchen;
  readonly recentTitles: string[];
  readonly language: Language;
  /** Given a dish to swap, only that dish is written. */
  readonly swap?: { readonly index: number; readonly plan: BatchAnswer };
}

/** Writes a session. Each dish is handed over as soon as it is complete. */
export class BatchWriter extends Context.Service<
  BatchWriter,
  {
    /** Answers null when nothing in the answer can be cooked. */
    write(
      brief: BatchBrief,
      onRecipe: (recipe: BatchRecipe) => Effect.Effect<void>,
    ): Effect.Effect<BatchAnswer | null>;
  }
>()('@gloups/server/planning/application/batch-writer/BatchWriter') {}
