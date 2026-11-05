import {
  batchAnswerSchema,
  batchRecipeSchema,
  type BatchAnswer,
  type BatchRecipe,
} from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { z } from 'zod';
import type { Agent } from '../../ai/agent.service';
import { inspiration } from '../../ai/variety';
import { IncrementalItemParser } from '../../logging/infrastructure/analysis/item-stream';
import { Logger } from '../../logger';
import { BatchWriter, type BatchBrief } from '../application/batch-writer';
import { BATCH_SYSTEM_PROMPT, buildBatchMessage } from './batch-prompt';

let cachedSchema: Record<string, unknown> | null = null;

function answerJsonSchema(): Record<string, unknown> {
  if (cachedSchema === null) {
    const { $schema, ...rest } = z.toJSONSchema(batchAnswerSchema, { io: 'input' }) as Record<
      string,
      unknown
    >;
    void $schema;
    cachedSchema = rest;
  }
  return cachedSchema;
}

function swapInstruction(message: string, swap: NonNullable<BatchBrief['swap']>): string {
  const old = swap.plan.recipes[swap.index];
  return `${message}\n\nPlats déjà retenus, que tu gardes tels quels:\n${swap.plan.recipes
    .map(
      (recipe, index) =>
        `${index}. ${recipe.title} (${recipe.mealType ?? 'lunch ou dinner'}), ${recipe.portions} portions`,
    )
    .join(
      '\n',
    )}\nÉcris un seul plat, qui remplace le plat ${swap.index} sans lui ressembler: mealType ${old.mealType ?? 'lunch'}, ${old.portions} portions, et il cuit à côté des autres avec les appareils qui restent libres. recipes ne contient que lui; steps ne donne que ses étapes, sans la mise en boîtes, qui existe déjà; shopping ne liste que ses ingrédients.`;
}

export function batchWriterLayer(agent: Agent) {
  const logger = new Logger('BatchWriter');

  const write = (brief: BatchBrief, onRecipe: (recipe: BatchRecipe) => Effect.Effect<void>) =>
    Effect.gen(function* () {
      const message = buildBatchMessage({
        cookDate: brief.cookDate,
        moments: brief.moments,
        minutes: brief.minutes,
        people: brief.people,
        inBox: brief.inBox,
        kitchen: brief.kitchen,
        recentTitles: brief.recentTitles,
        inspiration: brief.kitchen.novelty ? inspiration() : null,
      });
      const parser = new IncrementalItemParser('recipes');
      const generated = yield* agent.stream<unknown>(
        {
          system: BATCH_SYSTEM_PROMPT,
          // Most of the wait is the writing, not the thinking: low keeps the
          // minute of silence short, and the prompt keeps the answer lean.
          effort: 'low',
          text: brief.swap === undefined ? message : swapInstruction(message, brief.swap),
          schema: answerJsonSchema(),
          spend: { userId: brief.userId, purpose: brief.swap === undefined ? 'batch' : 'batch-swap' },
        },
        (delta) =>
          Effect.gen(function* () {
            for (const found of parser.push(delta)) {
              const recipe = batchRecipeSchema.safeParse(found);
              if (recipe.success) yield* onRecipe(recipe.data);
            }
          }),
      );

      const parsed = batchAnswerSchema.safeParse(generated.parsed);
      if (!parsed.success || parsed.data.recipes.length === 0) {
        yield* logger.error('Model returned no parseable batch');
        return null;
      }
      return parsed.data satisfies BatchAnswer;
    }).pipe(Effect.orDie);

  return Layer.succeed(BatchWriter, BatchWriter.of({ write }));
}
