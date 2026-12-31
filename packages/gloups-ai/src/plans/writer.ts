import { BatchAnswer, RecipeAnswer } from '@gloups/domain/Ai/BatchAnswer';
import { MealIdea, MealIdeas, WeekAnswer, WeekMeal } from '@gloups/domain/Ai/MealIdea';
import { PlanWriter } from '@gloups/domain/Ai/PlanWriter';
import type { Written } from '@gloups/domain/Ai/Written';
import type { Kitchen } from '@gloups/domain/rules/kitchen';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';

import { ask, type Question } from '../engine/ask.ts';
import { capturedEngine } from '../engine/capture.ts';
import { BATCH_SYSTEM_PROMPT, batchMessage } from './batch-prompt.ts';
import { IDEAS_SYSTEM_PROMPT, ideasMessage } from './ideas-prompt.ts';
import { inspiration } from './variety.ts';
import { WEEK_SYSTEM_PROMPT, weekMessage } from './week-prompt.ts';

/** A session needs a dish. The prompt does not say so: a filter without a description adds nothing to its JSON Schema. */
const CookableBatch = BatchAnswer.check(Schema.makeFilter(({ recipes }) => recipes.length > 0));

/** The whole as the port gives it, once it is there. */
const wholeAs =
  <Answer, Whole>(read: (answer: Answer) => Whole) =>
  <Part>(written: Written<Part, Answer>): Written<Part, Whole> =>
    written._tag === 'Done' ? { ...written, value: read(written.value) } : written;

export const PlanWriterLive = Layer.effect(
  PlanWriter,
  Effect.gen(function* () {
    const engine = yield* capturedEngine;

    const write = <Brief extends { readonly kitchen: Kitchen }, Whole, Part>(
      brief: Brief,
      questionOf: (brief: Brief & { readonly inspiration: string | null }) => Question<Whole, Part>,
    ) =>
      Effect.gen(function* () {
        return ask(questionOf({ ...brief, inspiration: brief.kitchen.novelty ? yield* inspiration : null }));
      }).pipe(
        Stream.unwrap,
        Stream.provideContext(engine),
      );

    return {
      ideas: (asked) =>
        write(asked, (brief) => ({
          answer: MealIdeas,
          caller: brief,
          effort: 'low',
          parts: { key: 'ideas', item: MealIdea },
          purpose: 'ideas',
          system: IDEAS_SYSTEM_PROMPT,
          text: ideasMessage(brief),
        })).pipe(Stream.map(wholeAs(({ ideas }) => ideas))),
      week: (asked) =>
        write(asked, (brief) => ({
          answer: WeekAnswer,
          caller: brief,
          effort: 'low',
          parts: { key: 'meals', item: WeekMeal },
          purpose: 'week',
          system: WEEK_SYSTEM_PROMPT,
          text: weekMessage(brief),
        })).pipe(Stream.map(wholeAs(({ meals }) => meals))),
      batch: (asked) =>
        write(asked, (brief) => ({
          answer: CookableBatch,
          caller: brief,
          // Most of the wait is the writing, not the thinking, and the prompt keeps the answer lean.
          effort: 'low',
          parts: { key: 'recipes', item: RecipeAnswer },
          purpose: brief.swap === undefined ? 'batch' : 'batch-swap',
          system: BATCH_SYSTEM_PROMPT,
          text: batchMessage(brief),
        })),
    };
  }),
);
