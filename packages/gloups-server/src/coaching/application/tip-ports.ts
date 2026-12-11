import type { DaySummary, ItemAlternative, Meal, TipAnswer, Goal } from '@gloups/contracts';
import { Context, type Effect, Schema } from 'effect';
import {
  AccountGone,
  AiUnavailable,
  HouseFull,
  QuotaExhausted,
  UnexpectedFailure,
} from '../../shared/domain/refusals';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';

/** Any refusal another context may answer with, as `Upstream` names them. */
const Upstream = Schema.Union([AccountGone, AiUnavailable, HouseFull, QuotaExhausted, Schema.instanceOf(UnexpectedFailure)]);

/** A refusal from the journal, carried whole. */
export class TipUpstream extends Schema.TaggedError<TipUpstream, { readonly brand: unique symbol }>()(
  'TipUpstream',
  { cause: Upstream },
) {}

export interface MealToTip {
  readonly eatenAt: Date;
  readonly title: string;
  readonly totalKcal: number;
  readonly status: string;
  /** Every line of the meal, in order. */
  readonly items: readonly {
    id: string;
    name: string;
    quantity: number;
    unit: string;
    kcal: number;
    proteinG: number;
    hidden: boolean;
    alternatives: ItemAlternative[];
  }[];
  readonly goal: Goal | undefined;
  readonly timeZone: string | undefined;
}

export interface TipBrief {
  readonly userId: UserId;
  readonly meal: MealToTip;
  readonly lines: MealToTip['items'];
  readonly day: DaySummary;
  readonly language: Language;
}

/** What tips need from the journal. */
export class TipJournal extends Context.Service<
  TipJournal,
  {
    meal(userId: UserId, mealId: string): Effect.Effect<MealToTip | undefined>;
    day(userId: UserId, date: string, now: Date): Effect.Effect<DaySummary>;
    removeItem(userId: UserId, mealId: string, itemId: string): Effect.Effect<Meal, TipUpstream>;
    resize(userId: UserId, mealId: string, itemId: string, quantity: number): Effect.Effect<Meal, TipUpstream>;
    swapItem(userId: UserId, mealId: string, itemId: string, name: string): Effect.Effect<Meal, TipUpstream>;
  }
>()('@gloups/server/coaching/application/tip-ports/TipJournal') {}

/** Asks the model what could make a meal lighter. */
export class TipWriter extends Context.Service<
  TipWriter,
  {
    /** Answers an empty list when nothing can be read: a tip is never owed. */
    write(brief: TipBrief): Effect.Effect<TipAnswer['tips']>;
  }
>()('@gloups/server/coaching/application/tip-ports/TipWriter') {}
