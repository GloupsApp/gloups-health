import { estimationSchema, safeParse } from '@gloups/contracts';
import { Array as Arr, Effect, Layer } from 'effect';
import { Agent } from '../../ai/agent';
import { ciqualTool, ground } from './analysis/ciqual';
import { localMoment } from './analysis/clock';
import { personalContext } from './analysis/context';
import { CORRECTION_SYSTEM_PROMPT, buildCorrectionMessage } from './analysis/correction-prompt';
import { ESTIMATION_SYSTEM_PROMPT, buildEstimationMessage } from './analysis/prompt';
import { UnparseableEstimation, estimationJsonSchema } from './analysis/schema';
import { Database } from '../../db/database';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import { MealEstimator, type MealImage } from '../application/meal-neighbours';
import { asUpstream } from '../../shared/domain/refusals';
import { MealUpstream } from '../domain/errors';
import { toEstimation, type StoredMeal } from '../domain/meal';
import { zoneOf } from './meal-slot';

function upstream(cause: Error) {
  return MealUpstream.make({ cause: asUpstream(cause) });
}

export const mealEstimatorLayer = Layer.effect(
  MealEstimator,
  Effect.gen(function* () {
    const agent = yield* Agent;
    const db = yield* Database;

    /**
     * Estimates a food on its own. The meal prompt does the job: it may well
     * answer with two lines for "un naan et un lassi", which is what was asked.
     * Its title and meal type are ignored, the lines are what matters.
     */
    const foods = (userId: UserId, text: string, eatenAt: Date, language: Language) =>
      Effect.gen(function* () {
        const context = yield* personalContext(db, userId, text);

        const answer = yield* agent.run<unknown>({
          system: ESTIMATION_SYSTEM_PROMPT,
          text: buildEstimationMessage({
            text,
            eatenAtLabel: localMoment(eatenAt, context.timeZone),
            recentCorrections: context.corrections,
            habits: context.habits,
            portions: context.portions,
          }),
          schema: estimationJsonSchema(),
          tools: [ciqualTool(language)],
          effort: 'low',
          spend: { userId, purpose: 'text' },
          language,
        });

        const estimation = safeParse(estimationSchema, answer.parsed);
        if (!estimation.success || estimation.data.notFood) return null;

        return Arr.map(ground(estimation.data).items, (item) => ({
          name: item.name,
          quantity: item.quantity,
          unit: item.unit,
          grams: item.grams,
          hidden: item.hidden,
          kcal: item.kcal,
          proteinG: item.proteinG,
          carbG: item.carbG,
          fatG: item.fatG,
          fiberG: item.fiberG,
          alcoholG: item.alcoholG,
        }));
      }).pipe(Effect.mapError(upstream));

    const correction = (
      meal: StoredMeal,
      text: string,
      userId: UserId,
      image: MealImage | undefined,
      language: Language,
    ) =>
      Effect.gen(function* () {
        const timeZone = yield* zoneOf(db, userId);
        const message = yield* buildCorrectionMessage({
          previous: toEstimation(meal),
          correction: text,
          eatenAtLabel: localMoment(meal.eatenAt, timeZone),
          photo: image !== undefined,
        });
        const ask = agent.run<unknown>({
          system: CORRECTION_SYSTEM_PROMPT,
          image,
          text: message,
          schema: estimationJsonSchema(),
          tools: [ciqualTool(language)],
          effort: 'low',
          spend: { userId, purpose: 'correction' },
          language,
        });

        let corrected = safeParse(estimationSchema, (yield* ask).parsed);
        // One more try before the person sees an error: a malformed answer is
        // rare, and the second one almost never is.
        if (!corrected.success) corrected = safeParse(estimationSchema, (yield* ask).parsed);
        if (!corrected.success) {
          return yield* UnparseableEstimation.make({ message: 'correction_unparseable' });
        }
        return ground(corrected.data);
      }).pipe(Effect.mapError(upstream));

    return MealEstimator.of({ foods, correction });
  }),
);
