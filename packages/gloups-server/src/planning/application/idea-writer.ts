import type { Kitchen, MealIdea, MealType } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import type { SlotTarget } from '../domain/slot-target';

export interface IdeasBrief {
  readonly userId: UserId;
  readonly date: string;
  readonly mealType: MealType;
  readonly target: SlotTarget;
  readonly kitchen: Kitchen;
  readonly recentTitles: string[];
  readonly language: Language;
}

/** Writes ideas. Each one is handed over as soon as it is complete. */
export class IdeaWriter extends Context.Service<
  IdeaWriter,
  {
    /** Answers the ideas of the whole answer, or null when it cannot be read. */
    write(
      brief: IdeasBrief,
      onIdea: (idea: MealIdea) => Effect.Effect<void>,
    ): Effect.Effect<MealIdea[] | null>;
  }
>()('@gloups/server/planning/application/idea-writer/IdeaWriter') {}
