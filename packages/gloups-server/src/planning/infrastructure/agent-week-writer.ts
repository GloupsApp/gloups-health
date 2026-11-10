import { weekAnswerSchema, type WeekMeal, safeParse, modelSchema, weekMealSchema } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { Agent } from '../../ai/agent';
import { inspiration } from '../../ai/variety';
import { IncrementalItemParser } from '../../logging/infrastructure/analysis/item-stream';
import { WeekWriter, type WeekBrief } from '../application/week-writer';
import { buildWeekMessage, WEEK_SYSTEM_PROMPT } from './week-prompt';

let cachedSchema: Record<string, unknown> | null = null;

function answerJsonSchema(): Record<string, unknown> {
  if (cachedSchema === null) {
    cachedSchema = modelSchema(weekAnswerSchema);
  }
  return cachedSchema;
}

export const weekWriterLayer = Layer.unwrap(
  Effect.gen(function* () {
    const agent = yield* Agent;
    const write = (brief: WeekBrief, onMeal: (meal: WeekMeal) => Effect.Effect<void>) =>
      Effect.gen(function* () {
        const parser = new IncrementalItemParser('meals');
        const answer = yield* agent.stream(
          {
            system: WEEK_SYSTEM_PROMPT,
            effort: 'low',
            text: buildWeekMessage({
              slots: brief.slots,
              recentTitles: brief.recentTitles,
              inspiration: brief.kitchen.novelty ? yield* inspiration : null,
              kitchen: brief.kitchen,
            }),
            schema: answerJsonSchema(),
            spend: { userId: brief.userId, purpose: 'week' },
            language: brief.language,
          },
          (delta) =>
            Effect.gen(function* () {
              for (const found of parser.push(delta)) {
                const meal = safeParse(weekMealSchema, found);
                if (meal.success) yield* onMeal(meal.data);
              }
            }),
        );

        const parsed = safeParse(weekAnswerSchema, answer.parsed);
        return parsed.success ? parsed.data.meals : null;
      }).pipe(Effect.orDie);

    return Layer.succeed(WeekWriter, WeekWriter.of({ write }));
  }),
);
