import type { CoachPlate, Lever } from '@gloups/contracts';
import { Context, type Effect, Schema } from 'effect';
import {
  AccountGone,
  AiUnavailable,
  HouseFull,
  QuotaExhausted,
  UnexpectedFailure,
} from '../../shared/domain/refusals';
import type { QuotaState } from '../../shared/domain/quota';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import type { CoachMeal } from '../domain/coach';

/** Any refusal another context may answer with, as `Upstream` names them. */
const Upstream = Schema.Union([AccountGone, AiUnavailable, HouseFull, QuotaExhausted, Schema.instanceOf(UnexpectedFailure)]);

/** A refusal from outside Coaching, carried whole. */
export class CoachUpstream extends Schema.TaggedError<CoachUpstream, { readonly brand: unique symbol }>()(
  'CoachUpstream',
  { cause: Upstream },
) {}

export interface CoachMessage {
  readonly id: string;
  readonly role: string;
  readonly content: string;
  readonly createdAt: Date;
  readonly meals: CoachMeal[];
  readonly plate: CoachPlate | null;
}

/** What one turn said and did. */
export interface CoachTurn {
  readonly text: string;
  readonly meals: CoachMeal[];
  /** Set when this turn chose the week's lever. */
  readonly lever: Lever | null;
  /** Set when this turn portioned out a plate. */
  readonly plate: CoachPlate | null;
}

export type CoachEvent = string | null | { tool: string };

/** Where the conversation is kept. */
export class CoachThreads extends Context.Service<
  CoachThreads,
  {
    clear(userId: UserId): Effect.Effect<void>;
    lever(userId: UserId): Effect.Effect<Lever | null>;
    /** The messages the screen shows, newest first. */
    recent(userId: UserId): Effect.Effect<CoachMessage[]>;
    /** Which of these meals are still in the journal. */
    stillLogged(userId: UserId, mealIds: readonly string[]): Effect.Effect<string[]>;
    answer(userId: UserId, messageId: string): Effect.Effect<CoachMessage | undefined>;
    notePlate(messageId: string, meals: CoachMeal[], plate: CoachPlate): Effect.Effect<void>;
    /**
     * Keeps the question and its answer together. The question is stamped when
     * it was asked: written together they would share an instant, and a thread
     * read back by time could hand over the answer before the question.
     */
    saveTurn(userId: UserId, question: string, askedAt: Date, turn: CoachTurn): Effect.Effect<string>;
  }
>()('@gloups/server/coaching/application/coach-ports/CoachThreads') {}

/** The coach's side of a conversation. */
export class CoachMind extends Context.Service<
  CoachMind,
  {
    /** Answers in the language the person reads. */
    converse(
      userId: UserId,
      question: string,
      language: Language,
      emit: (event: CoachEvent) => Effect.Effect<void>,
    ): Effect.Effect<CoachTurn, CoachUpstream>;
    /** Notes a plate through the same analysis as a typed meal. */
    /** The same request id logs the plate once, however many times it is asked. */
    logPlate(
      userId: UserId,
      plate: CoachPlate,
      language: Language,
      requestId: string,
    ): Effect.Effect<CoachMeal, CoachUpstream>;
  }
>()('@gloups/server/coaching/application/coach-ports/CoachMind') {}

/** The questions a person may still ask this week. */
export class CoachQuestions extends Context.Service<
  CoachQuestions,
  {
    consume(userId: UserId, now: Date): Effect.Effect<QuotaState, CoachUpstream>;
    release(userId: UserId, now: Date): Effect.Effect<void>;
  }
>()('@gloups/server/coaching/application/coach-ports/CoachQuestions') {}
