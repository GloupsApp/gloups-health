import { mealIdeaSchema, mealIdeasSchema, type MealIdea } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { z } from 'zod';
import type { Agent } from '../../ai/agent.service';
import { inspiration } from '../../ai/variety';
import { IncrementalItemParser } from '../../logging/infrastructure/analysis/item-stream';
import { IdeaWriter, type IdeasBrief } from '../application/idea-writer';
import { buildIdeasMessage, IDEAS_SYSTEM_PROMPT } from './ideas-prompt';

let cachedSchema: Record<string, unknown> | null = null;

function ideasJsonSchema(): Record<string, unknown> {
  if (cachedSchema === null) {
    const { $schema, ...rest } = z.toJSONSchema(mealIdeasSchema, { io: 'input' }) as Record<string, unknown>;
    void $schema;
    cachedSchema = rest;
  }
  return cachedSchema;
}

export function ideaWriterLayer(agent: Agent) {
  const write = (brief: IdeasBrief, onIdea: (idea: MealIdea) => Effect.Effect<void>) =>
    Effect.gen(function* () {
      const parser = new IncrementalItemParser('ideas');
      const answer = yield* agent.stream<unknown>(
        {
          system: IDEAS_SYSTEM_PROMPT,
          effort: 'low',
          text: buildIdeasMessage({
            date: brief.date,
            mealType: brief.mealType,
            remainingKcal: brief.target.remainingKcal,
            mealKcal: brief.target.kcal,
            meal: brief.target,
            recentTitles: brief.recentTitles,
            inspiration: brief.kitchen.novelty ? inspiration() : null,
            kitchen: brief.kitchen,
          }),
          schema: ideasJsonSchema(),
          spend: { userId: brief.userId, purpose: 'ideas' },
        },
        (delta) =>
          Effect.gen(function* () {
            for (const found of parser.push(delta)) {
              const idea = mealIdeaSchema.safeParse(found);
              if (idea.success) yield* onIdea(idea.data);
            }
          }),
      );

      const parsed = mealIdeasSchema.safeParse(answer.parsed);
      return parsed.success ? parsed.data.ideas : null;
    }).pipe(Effect.orDie);

  return Layer.succeed(IdeaWriter, IdeaWriter.of({ write }));
}
