import { weekAnswerSchema, type WeekMeal } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { z } from 'zod';
import type { Agent } from '../../ai/agent.service';
import { inspiration } from '../../ai/variety';
import { IncrementalItemParser } from '../../logging/infrastructure/analysis/item-stream';
import { WeekWriter, type WeekBrief } from '../application/week-writer';
import { buildWeekMessage, WEEK_SYSTEM_PROMPT } from './week-prompt';

const itemSchema = weekAnswerSchema.shape.meals.element;

let cachedSchema: Record<string, unknown> | null = null;

function answerJsonSchema(): Record<string, unknown> {
  if (cachedSchema === null) {
    const { $schema, ...rest } = z.toJSONSchema(weekAnswerSchema, { io: 'input' }) as Record<string, unknown>;
    void $schema;
    cachedSchema = rest;
  }
  return cachedSchema;
}

export function weekWriterLayer(agent: Agent) {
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
            inspiration: brief.kitchen.novelty ? inspiration() : null,
            kitchen: brief.kitchen,
          }),
          schema: answerJsonSchema(),
          spend: { userId: brief.userId, purpose: 'week' },
        },
        (delta) =>
          Effect.gen(function* () {
            for (const found of parser.push(delta)) {
              const meal = itemSchema.safeParse(found);
              if (meal.success) yield* onMeal(meal.data);
            }
          }),
      );

      const parsed = weekAnswerSchema.safeParse(answer.parsed);
      return parsed.success ? parsed.data.meals : null;
    }).pipe(Effect.orDie);

  return Layer.succeed(WeekWriter, WeekWriter.of({ write }));
}
