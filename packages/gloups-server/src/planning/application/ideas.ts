import type { AccountGone, QuotaExhausted } from '../../shared/domain/refusals';
import type { MealIdea, MealType } from '@gloups/contracts';
import { Array as Arr, Context, DateTime, Effect, Layer } from 'effect';
import type { QuotaState } from '../../shared/domain/quota';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import { IdeasNotWritten } from '../domain/errors';
import { ceilingKcal, MIN_KCAL, slotTarget } from '../domain/slot-target';
import { CoachAllowance } from './coach-allowance';
import { CookingContext } from './cooking-context';
import { IdeaWriter } from './idea-writer';

const MAX_IDEAS = 3;

export type IdeasEvent =
  | { type: 'idea'; idea: MealIdea }
  | { type: 'done'; quota: QuotaState }
  | { type: 'full' };

export class Ideas extends Context.Service<
  Ideas,
  {
    /**
     * Three meals sized for one meal of that day, in this person's taste,
     * handed over one by one as the model writes them: the first idea lands in
     * a few seconds rather than the three in a minute. The figures are a
     * promise rather than a measure, and the plate is still weighed if photographed.
     */
    stream(
      userId: UserId,
      mealType: MealType,
      date: string,
      language: Language,
      emit: (event: IdeasEvent) => Effect.Effect<void>,
    ): Effect.Effect<void, AccountGone | IdeasNotWritten | QuotaExhausted>;
  }
>()('@gloups/server/planning/application/ideas') {
  static readonly layer = Layer.effect(
    Ideas,
    Effect.gen(function* () {
      const allowance = yield* CoachAllowance;
      const cooking = yield* CookingContext;
      const writer = yield* IdeaWriter;

      const stream = Effect.fn('Ideas.stream')(function* (
        userId: UserId,
        mealType: MealType,
        date: string,
        language: Language,
        emit: (event: IdeasEvent) => Effect.Effect<void>,
      ) {
        const now = yield* DateTime.nowAsDate;
        const brief = yield* cooking.readDays(userId, [date], now);
        const target = slotTarget(brief.summaries[0], {
          date,
          mealType,
          now,
          timeZone: brief.timeZone,
          skipped: brief.skipped,
        });
        if (target.kcal < MIN_KCAL) {
          yield* emit({ type: 'full' });
          return;
        }
        const ceiling = ceilingKcal(target);
        const quota = yield* allowance.consume(userId, now);

        let sent = 0;
        const ideas = yield* writer.write(
          {
            userId,
            date,
            mealType,
            target,
            kitchen: brief.kitchen,
            recentTitles: brief.recentTitles,
            language,
          },
          (idea) =>
            Effect.suspend(() => {
              // A meal that does not fit is not an idea, whatever the model believes.
              if (idea.totalKcal > ceiling || sent >= MAX_IDEAS) return Effect.void;
              sent += 1;
              return emit({ type: 'idea', idea });
            }),
        ).pipe(
          // Any way the model fails gives the question back, a defect included.
          Effect.onError(() => (quota.limit === null ? Effect.void : allowance.release(userId, now))),
        );

        if (sent === 0) {
          if (ideas === null) {
            yield* Effect.logError('Model returned no parseable ideas');
            if (quota.limit !== null) yield* allowance.release(userId, now);
            return yield* IdeasNotWritten.make({});
          }
          yield* Effect.forEach(
            Arr.filter(ideas, (idea) => idea.totalKcal <= ceiling),
            (idea) => emit({ type: 'idea', idea }),
            { concurrency: 1, discard: true },
          );
        }

        yield* emit({ type: 'done', quota });
      });

      return Ideas.of({ stream });
    }),
  );
}
