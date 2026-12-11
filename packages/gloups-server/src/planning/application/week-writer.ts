import type { Kitchen, WeekMeal } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import type { SlotTarget } from '../domain/slot-target';
import type { Slot } from '../domain/planned-meal';

export interface WeekBrief {
  readonly userId: UserId;
  readonly slots: (Slot & { readonly target: SlotTarget })[];
  readonly kitchen: Kitchen;
  readonly recentTitles: string[];
  readonly language: Language;
}

/** Writes a week. Each meal is handed over as soon as it is complete. */
export class WeekWriter extends Context.Service<
  WeekWriter,
  {
    /** Answers the meals of the whole answer, or null when it cannot be read. */
    write(
      brief: WeekBrief,
      onMeal: (meal: WeekMeal) => Effect.Effect<void>,
    ): Effect.Effect<WeekMeal[] | null>;
  }
>()('@gloups/server/planning/application/week-writer/WeekWriter') {}
