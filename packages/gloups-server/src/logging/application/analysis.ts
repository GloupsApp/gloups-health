import type { EstimationItem, Meal } from '@gloups/contracts';
import { Context, DateTime, Effect, Layer, Result } from 'effect';
import { localHour } from '../../shared/domain/local-hour';
import type { QuotaState } from '../../shared/domain/quota';
import { NotFood, type MealUpstream } from '../domain/errors';
import {
  EstimatedMeals,
  EstimationCache,
  EstimationWriter,
  PersonalContexts,
  type PhotoRequest,
  type TextRequest,
} from './estimations';
import { MealAllowance } from './meal-neighbours';
import { MealRecords } from './meal-records';

export interface TextAnalysis {
  readonly meal: Meal;
  readonly quota: QuotaState;
  readonly cached: boolean;
}

export interface AnalysisItem {
  readonly type: 'item';
  readonly item: EstimationItem;
}

export type PhotoAnalysis =
  | { type: 'done'; meal: Meal; quota: QuotaState; cached: boolean }
  | { type: 'error'; code: 'quota_exhausted' | 'unavailable' | 'analysis_failed' | 'no_food' };

export class Analysis extends Context.Service<
  Analysis,
  {
    analyseText(request: TextRequest): Effect.Effect<TextAnalysis, NotFood | MealUpstream>;
    analysePhoto(
      request: PhotoRequest,
      emit: (event: AnalysisItem) => Effect.Effect<void>,
    ): Effect.Effect<PhotoAnalysis, MealUpstream>;
  }
>()('@gloups/server/logging/application/analysis') {
  static readonly layer = Layer.effect(
    Analysis,
    Effect.gen(function* () {
      const allowance = yield* MealAllowance;
      const cache = yield* EstimationCache;
      const contexts = yield* PersonalContexts;
      const meals = yield* EstimatedMeals;
      const records = yield* MealRecords;
      const writer = yield* EstimationWriter;

      const analyseText = Effect.fn('Analysis.analyseText')(function* (request: TextRequest) {
        const { userId } = request;
        const context = yield* contexts.read(userId, request.text);
        const key = yield* cache.textKey(
          request.text,
          localHour(request.eatenAt, context.timeZone),
          context,
          request.language,
        );
        const cached = yield* cache.read(key);

        if (cached !== null) {
          const { meal } = yield* meals.saveText(request, cached);
          return { meal, quota: yield* allowance.peek(userId), cached: true };
        }

        const reservedAt = yield* DateTime.nowAsDate;
        const quota = yield* allowance.consume(userId, reservedAt);
        const release = quota.limit === null ? Effect.void : allowance.release(userId, reservedAt);

        const answer = yield* writer.text(request, context).pipe(Effect.onError(() => release));
        // A sentence with no food in it is not a meal at zero calories, and it
        // should not cost an analysis either.
        if (answer.estimation.notFood) {
          yield* release;
          return yield* NotFood.make({});
        }
        // The model recorded is the one that actually answered, which is not always
        // the configured one once a fallback kicks in.
        yield* cache.write(key, answer);

        const saved = yield* meals.saveText(request, answer).pipe(Effect.onError(() => release));
        // A twin send already logged it: one meal costs one analysis.
        if (saved.replayed) {
          yield* release;
          return { meal: saved.meal, quota: yield* allowance.peek(userId), cached: true };
        }
        return { meal: saved.meal, quota, cached: false };
      });

      const analysePhoto = Effect.fn('Analysis.analysePhoto')(function* (
        request: PhotoRequest,
        emit: (event: AnalysisItem) => Effect.Effect<void>,
      ) {
        const { userId } = request;
        // A phone whose answer was lost sends the same photo again, and the model
        // was already paid to read it. The name of the send survives a lost answer.
        const logged = yield* records.alreadyLogged(userId, request.requestId);
        if (logged !== null) {
          const quota = yield* allowance.peek(userId);
          return { type: 'done', meal: logged, quota, cached: true } satisfies PhotoAnalysis;
        }

        const key = yield* cache.photoKey(request);
        // Read alongside the cache: a new photo, which is nearly every photo, misses it.
        const [cached, context] = yield* Effect.all([cache.read(key), contexts.read(userId)], {
          concurrency: 'unbounded',
        });

        if (cached !== null && !cached.estimation.notFood) {
          for (const item of cached.estimation.items) yield* emit({ type: 'item', item });
          const { meal } = yield* meals.savePhoto(request, cached);
          const quota = yield* allowance.peek(userId);
          return { type: 'done', meal, quota, cached: true } satisfies PhotoAnalysis;
        }

        const reservedAt = yield* DateTime.nowAsDate;
        const reservation = yield* Effect.result(allowance.consume(userId, reservedAt));
        if (Result.isFailure(reservation)) {
          // The day's ceiling for everyone reads as a busy server.
          return {
            type: 'error',
            code: reservation.failure.cause._tag === 'HouseFull' ? 'unavailable' : 'quota_exhausted',
          } satisfies PhotoAnalysis;
        }

        const quota = reservation.success;
        const release = quota.limit === null ? Effect.void : allowance.release(userId, reservedAt);
        const answer = yield* writer
          .photo(request, context, (item) => emit({ type: 'item', item }))
          .pipe(
            Effect.onError(() => release),
            Effect.result,
          );
        if (Result.isFailure(answer)) {
          yield* Effect.logError(`Photo analysis failed: ${answer.failure.cause._tag}`);
          return { type: 'error', code: 'analysis_failed' } satisfies PhotoAnalysis;
        }

        if (answer.success.estimation.notFood) {
          yield* release;
          return { type: 'error', code: 'no_food' } satisfies PhotoAnalysis;
        }

        const [, saved] = yield* Effect.all(
          [cache.write(key, answer.success), meals.savePhoto(request, answer.success)],
          { concurrency: 'unbounded' },
        ).pipe(Effect.onError(() => release));
        // A twin send already logged it: one meal costs one analysis.
        if (saved.replayed) {
          yield* release;
          return { type: 'done', meal: saved.meal, quota: yield* allowance.peek(userId), cached: true } satisfies PhotoAnalysis;
        }
        return { type: 'done', meal: saved.meal, quota, cached: false } satisfies PhotoAnalysis;
      });

      return Analysis.of({ analyseText, analysePhoto });
    }),
  );
}
