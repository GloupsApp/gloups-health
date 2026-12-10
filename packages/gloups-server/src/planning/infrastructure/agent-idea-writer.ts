import { mealIdeaSchema, mealIdeasSchema, type MealIdea, safeParse, modelSchema } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { Agent } from '../../ai/agent';
import { inspiration } from '../../ai/variety';
import { streamItems } from '../../logging/infrastructure/analysis/item-stream';
import { IdeaWriter, type IdeasBrief } from '../application/idea-writer';
import { buildIdeasMessage, IDEAS_SYSTEM_PROMPT } from './ideas-prompt';

let cachedSchema: Record<string, unknown> | null = null;

function ideasJsonSchema(): Record<string, unknown> {
  if (cachedSchema === null) {
    cachedSchema = modelSchema(mealIdeasSchema);
  }
  return cachedSchema;
}

export const ideaWriterLayer = Layer.unwrap(
  Effect.gen(function* () {
    const agent = yield* Agent;
    const write = (brief: IdeasBrief, onIdea: (idea: MealIdea) => Effect.Effect<void>) =>
      Effect.gen(function* () {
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
              inspiration: brief.kitchen.novelty ? yield* inspiration : null,
              kitchen: brief.kitchen,
            }),
            schema: ideasJsonSchema(),
            spend: { userId: brief.userId, purpose: 'ideas' },
            language: brief.language,
          },
          streamItems('ideas', (found) => {
            const idea = safeParse(mealIdeaSchema, found);
            return idea.success ? onIdea(idea.data) : Effect.void;
          }),
        );

        const parsed = safeParse(mealIdeasSchema, answer.parsed);
        return parsed.success ? parsed.data.ideas : null;
      }).pipe(Effect.orDie);

    return Layer.succeed(IdeaWriter, IdeaWriter.of({ write }));
  }),
);
