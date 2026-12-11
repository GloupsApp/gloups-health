import type { Lever } from '@gloups/contracts';
import { Array as Arr, Context, DateTime, Effect, Layer, Option, Schema } from 'effect';
import type { QuotaState } from '../../shared/domain/quota';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import type { CoachMeal } from '../domain/coach';
import {
  CoachMind,
  CoachQuestions,
  CoachThreads,
  type CoachEvent,
  type CoachMessage,
  type CoachTurn,
  type CoachUpstream,
} from './coach-ports';

export class PlateNotFound extends Schema.TaggedError<PlateNotFound, { readonly brand: unique symbol }>()(
  'PlateNotFound',
  {},
) {}

export interface CoachReply extends CoachTurn {
  /** The answer as stored, so the phone can note its plate later. */
  readonly messageId: string;
  readonly quota: QuotaState;
}

export class Coach extends Context.Service<
  Coach,
  {
    /**
     * Closes the conversation. A chat log nobody scrolls is worth less than a
     * clean slate: what the coach needs to know about someone lives in their
     * meals and their corrections, not in last week's small talk.
     */
    clear(userId: UserId): Effect.Effect<void>;
    /** Her latest lever, this week's or an older one the phone reads as past. */
    lever(userId: UserId): Effect.Effect<Lever | null>;
    history(userId: UserId): Effect.Effect<CoachMessage[]>;
    /**
     * Notes the plate an answer portioned out, once: the meal joins the answer's
     * meals, so the thread shows it noted and can take it back like any other.
     */
    notePlate(
      userId: UserId,
      messageId: string,
      language: Language,
    ): Effect.Effect<CoachMeal, PlateNotFound | CoachUpstream>;
    ask(
      userId: UserId,
      question: string,
      language: Language,
      emit: (event: CoachEvent) => Effect.Effect<void>,
    ): Effect.Effect<CoachReply, CoachUpstream>;
  }
>()('@gloups/server/coaching/application/coach') {
  static readonly layer = Layer.effect(
    Coach,
    Effect.gen(function* () {
      const threads = yield* CoachThreads;
      const mind = yield* CoachMind;
      const questions = yield* CoachQuestions;

      const clear = Effect.fn('Coach.clear')(function* (userId: UserId) {
        yield* threads.clear(userId);
      });

      const lever = Effect.fn('Coach.lever')(function* (userId: UserId) {
        return yield* threads.lever(userId);
      });

      const history = Effect.fn('Coach.history')(function* (userId: UserId) {
        const thread = (yield* threads.recent(userId)).reverse();

        // An addition taken back since, from the bubble or the journal, reads as such.
        const added = Arr.flatMap(thread, (message) =>
          Arr.map(
            Arr.filter(message.meals, (meal) => meal.action === 'logged'),
            (meal) => meal.id,
          ),
        );
        if (added.length === 0) return thread;

        const logged = yield* threads.stillLogged(userId, added);
        const still = new Set(logged);
        return Arr.map(thread, (message) => ({
          ...message,
          meals: Arr.map(message.meals, (meal) =>
            meal.action === 'logged' && !still.has(meal.id) ? { ...meal, undone: true } : meal,
          ),
        }));
      });

      const notePlate = Effect.fn('Coach.notePlate')(function* (
        userId: UserId,
        messageId: string,
        language: Language,
      ) {
        const message = yield* threads.answer(userId, messageId);
        if (message === undefined || message.plate === null) return yield* PlateNotFound.make({});
        const { meals, plate } = message;

        if (plate.mealId !== undefined) {
          const noted = Arr.findFirst(meals, (meal) => meal.id === plate.mealId);
          const kept = yield* threads.stillLogged(userId, [plate.mealId]);
          if (kept.length > 0 && Option.isSome(noted)) return noted.value;
        }

        // A double tap asks twice before the first answer lands: the request id keeps it one meal.
        const meal = yield* mind.logPlate(userId, plate, language, `coach-plate:${messageId}`);
        yield* threads.notePlate(messageId, [...meals, meal], { ...plate, mealId: meal.id });
        return meal;
      });

      const ask = Effect.fn('Coach.ask')(function* (
        userId: UserId,
        question: string,
        language: Language,
        emit: (event: CoachEvent) => Effect.Effect<void>,
      ) {
        const askedAt = yield* DateTime.nowAsDate;
        const quota = yield* questions.consume(userId, askedAt);
        // Any way the turn fails gives the question back, a defect included.
        const turn = yield* mind.converse(userId, question, language, emit).pipe(
          Effect.onError(() =>
            (quota.limit === null ? Effect.void : questions.release(userId, askedAt)).pipe(
              Effect.andThen(Effect.logError('Coach turn failed')),
            ),
          ),
        );

        const messageId = yield* threads.saveTurn(userId, question, askedAt, turn);
        return { ...turn, messageId, quota };
      });

      return Coach.of({ clear, lever, history, notePlate, ask });
    }),
  );
}
