import type { AccountGone, QuotaExhausted } from '../../shared/domain/refusals';
import { dealBoxes, type Batch, type BatchAnswer, type BatchRecipe, type BatchRequest } from '@gloups/contracts';
import { Array as Arr, Clock, Context, DateTime, Effect, Layer } from 'effect';
import type { QuotaState } from '../../shared/domain/quota';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import {
  CURRENT_MS,
  DRAFT_MS,
  momentTargets,
  replaceDish,
  sessionMinutes,
  sessionShopping,
  withoutStraySteps,
  type BatchId,
} from '../domain/batch';
import { BatchNotFound, BatchNotWritten, RecipeNotFound } from '../domain/errors';
import { BatchSessions } from './batch-sessions';
import { BatchWriter } from './batch-writer';
import { CoachAllowance } from './coach-allowance';
import { CookingContext } from './cooking-context';
import { Pantry } from './pantry';
import { PlannedMeals } from './planned-meals';
import { ShoppingItems } from './shopping-items';
import { dateAt } from '../../shared/domain/wall-clock';

export type BatchEvent =
  | { type: 'started' }
  | { type: 'recipe'; recipe: BatchRecipe }
  | { type: 'done'; batch: Batch; quota: QuotaState };

type Emit = (event: BatchEvent) => Effect.Effect<void>;

export class Batches extends Context.Service<
  Batches,
  {
    /**
     * A session's dishes, handed over one by one as the model writes them, then
     * the whole plan with its boxes dealt out. Nothing is planned yet: the
     * person sees the week first and says yes.
     */
    compose(
      userId: UserId,
      request: BatchRequest,
      language: Language,
      emit: Emit,
    ): Effect.Effect<void, AccountGone | BatchNotWritten | BatchNotFound | QuotaExhausted>;
    /** One dish of a proposal not yet said yes to, replaced by another. */
    swap(
      userId: UserId,
      id: BatchId,
      index: number,
      language: Language,
      emit: Emit,
    ): Effect.Effect<void, AccountGone | BatchNotWritten | BatchNotFound | QuotaExhausted | RecipeNotFound>;
    /**
     * The proposal composed in the last two hours and not yet said yes to: a
     * stream cut on the way still leaves its answer here, already paid for.
     */
    draft(userId: UserId): Effect.Effect<Batch | null>;
    /** Says yes to a session: its boxes join the week and its shopping the list. */
    confirm(userId: UserId, id: BatchId, language: Language): Effect.Effect<Batch, BatchNotFound>;
    /** The session being cooked or eaten through: the latest one said yes to, for a week. */
    current(userId: UserId): Effect.Effect<Batch | null>;
    /** Called off: the boxes not yet eaten leave the week, the shopping stays. */
    remove(userId: UserId, id: BatchId): Effect.Effect<void, BatchNotFound>;
  }
>()('@gloups/server/planning/application/batches') {
  static readonly layer = Layer.effect(
    Batches,
    Effect.gen(function* () {
      const sessions = yield* BatchSessions;
      const writer = yield* BatchWriter;
      const allowance = yield* CoachAllowance;
      const cooking = yield* CookingContext;
      const pantry = yield* Pantry;
      const plans = yield* PlannedMeals;
      const items = yield* ShoppingItems;

      const write = Effect.fn('Batches.write')(function* (
        userId: UserId,
        request: BatchRequest,
        language: Language,
        emit: Emit,
        swap?: { readonly id: BatchId; readonly index: number; readonly plan: BatchAnswer },
      ) {
        const now = yield* DateTime.nowAsDate;
        const brief = yield* cooking.read(userId, now);
        const quota = yield* allowance.consume(userId, now);
        // The question is paid for: the caller can open the stream now, long
        // before the model has anything to say.
        yield* emit({ type: 'started' });

        const moments = momentTargets(request.slots, request.cookDate, brief.budget, brief.skipped);
        const minutes = sessionMinutes(moments, request.inBox);
        const written = yield* writer.write(
          {
            userId,
            cookDate: request.cookDate,
            moments,
            minutes,
            people: request.people,
            inBox: request.inBox,
            kitchen: brief.kitchen,
            recentTitles: brief.recentTitles,
            language,
            swap,
          },
          (recipe) => emit({ type: 'recipe', recipe }),
        ).pipe(
          // Any way the model fails gives the question back, a defect included.
          Effect.onError(() => (quota.limit === null ? Effect.void : allowance.release(userId, now))),
        );
        if (written === null) {
          if (quota.limit !== null) yield* allowance.release(userId, now);
          return yield* BatchNotWritten.make({});
        }

        const clean = withoutStraySteps(written);
        const plan = swap === undefined ? clean : replaceDish(swap.plan, swap.index, clean);
        const boxes = dealBoxes(plan.recipes, request.slots, request.cookDate);

        const batch = yield* plans.withPlanLock(
          userId,
          Effect.gen(function* () {
            if (swap === undefined) {
              return yield* sessions.replaceDrafts(userId, { ...request, minutes, plan, boxes });
            }
            const updated = yield* sessions.updateDraft(userId, swap.id, plan, boxes);
            if (updated === undefined) return yield* BatchNotFound.make({});
            return updated;
          }),
        );
        yield* emit({ type: 'done', batch, quota });
      });

      const compose = Effect.fn('Batches.compose')(function* (
        userId: UserId,
        request: BatchRequest,
        language: Language,
        emit: Emit,
      ) {
        yield* write(userId, request, language, emit);
      });

      const swap = Effect.fn('Batches.swap')(function* (
        userId: UserId,
        id: BatchId,
        index: number,
        language: Language,
        emit: Emit,
      ) {
        const draft = yield* sessions.findDraft(userId, id);
        if (draft === undefined) return yield* BatchNotFound.make({});
        const { batch, slots } = draft;
        if (index >= batch.recipes.length) return yield* RecipeNotFound.make({});

        yield* write(
          userId,
          {
            cookDate: batch.cookDate,
            // A session from before slots were kept deals over the boxes it had.
            slots: slots.length > 0 ? slots : Arr.map(batch.boxes, ({ date, mealType }) => ({ date, mealType })),
            people: batch.people,
            inBox: batch.inBox,
          },
          language,
          emit,
          { id, index, plan: { recipes: batch.recipes, steps: batch.steps, shopping: batch.shopping } },
        );
      });

      const draft = Effect.fn('Batches.draft')(function* (userId: UserId) {
        const now = yield* Clock.currentTimeMillis;
        return yield* sessions.latestDraft(userId, dateAt(now - DRAFT_MS));
      });

      const current = Effect.fn('Batches.current')(function* (userId: UserId) {
        const now = yield* Clock.currentTimeMillis;
        return yield* sessions.latestConfirmed(userId, dateAt(now - CURRENT_MS));
      });

      const confirm = Effect.fn('Batches.confirm')(function* (userId: UserId, id: BatchId, language: Language) {
        const stocked = yield* pantry.read(userId);
        return yield* plans.withPlanLock(
          userId,
          Effect.gen(function* () {
            const batch = yield* sessions.lock(userId, id);
            if (batch === undefined) return yield* BatchNotFound.make({});
            if (batch.confirmed) return batch;

            const waiting = yield* items.waiting(userId);
            const { fresh, joining } = sessionShopping(batch, waiting, stocked);
            yield* sessions.placeBoxes(userId, batch, language);
            if (fresh.length > 0) yield* sessions.addLines(userId, id, fresh);
            yield* sessions.joinLines(userId, id, joining);
            yield* sessions.confirm(userId, id);
            return { ...batch, confirmed: true };
          }),
        );
      });

      const remove = Effect.fn('Batches.remove')(function* (userId: UserId, id: BatchId) {
        yield* plans.withPlanLock(
          userId,
          Effect.gen(function* () {
            const held = yield* sessions.hold(userId, id);
            if (!held) return yield* BatchNotFound.make({});
            yield* sessions.remove(userId, id);
          }),
        );
      });

      return Batches.of({ compose, swap, draft, confirm, current, remove });
    }),
  );
}
