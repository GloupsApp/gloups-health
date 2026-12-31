import { describe, expect, it } from 'bun:test';
import { BatchAnswer } from '@gloups/domain/Ai/BatchAnswer';
import { MealIdeas, WeekAnswer } from '@gloups/domain/Ai/MealIdea';
import { PlanWriter } from '@gloups/domain/Ai/PlanWriter';
import { Kitchen } from '@gloups/domain/rules/kitchen';
import { Array as Arr, Effect, Layer, Random, Schema, Stream } from 'effect';

import { PlanWriterLive } from '../../src/plans/writer.ts';
import { engine, sam, scoped } from '../engine/engine.ts';
import { cases, SEED } from '../golden/cases.ts';
import { type GoldenCase, goldenRequests, type Language, languagesOf } from '../golden/golden.ts';
import { replyTo } from '../provider-stub.ts';

type Plan = Extract<GoldenCase, { readonly call: 'batch' | 'ideas' | 'week' }>;
const isPlan = (golden: GoldenCase): golden is Plan =>
  golden.call === 'ideas' || golden.call === 'week' || golden.call === 'batch';

const readKitchen = Schema.decodeUnknownEffect(Kitchen);

/** All that is handed over for the case, to its end. */
const write = Effect.fnUntraced(function* (golden: Plan, ...[language]: [language: Language]) {
  const writer = yield* PlanWriter;
  const caller = { ...sam, language };
  const kitchen = yield* readKitchen(golden.input.kitchen);
  switch (golden.call) {
    case 'ideas':
      return yield* writer.ideas({ ...caller, ...golden.input, kitchen }).pipe(Stream.runCollect);
    case 'week':
      return yield* writer.week({ ...caller, ...golden.input, kitchen }).pipe(Stream.runCollect);
    case 'batch': {
      const { swap, ...session } = golden.input;
      const brief = { ...caller, ...session, kitchen };
      if (swap === undefined) return yield* writer.batch(brief).pipe(Stream.runCollect);
      const plan = yield* Schema.decodeUnknownEffect(BatchAnswer)(swap.plan);
      return yield* writer.batch({ ...brief, swap: { index: swap.index, plan } }).pipe(Stream.runCollect);
    }
  }
});

/** The parts and the whole of the scripted answer. */
const answered = ({ answers, call }: Plan) => {
  const [answer] = answers;
  const text = answer !== undefined && 'text' in answer ? answer.text : '';
  switch (call) {
    case 'ideas':
      return Effect.map(Schema.decodeEffect(Schema.fromJsonString(MealIdeas))(text), ({ ideas }) => ({
        parts: ideas,
        value: ideas,
      }));
    case 'week':
      return Effect.map(Schema.decodeEffect(Schema.fromJsonString(WeekAnswer))(text), ({ meals }) => ({
        parts: meals,
        value: meals,
      }));
    case 'batch':
      return Effect.map(Schema.decodeEffect(Schema.fromJsonString(BatchAnswer))(text), (plan) => ({
        parts: plan.recipes,
        value: plan,
      }));
  }
};

describe('a plan', () => {
  for (const golden of Arr.filter(cases, isPlan)) {
    for (const language of languagesOf(golden)) {
      const id = `${golden.name}.${language}` as const;
      it(`${id} is asked with the bytes of today, and handed over`, () =>
        Effect.gen(function* () {
          const expected = yield* goldenRequests(id);
          const { bodies, layer, spent } = yield* engine(Arr.map(golden.answers, replyTo));
          const written = yield* write(golden, language).pipe(
            Random.withSeed(SEED),
            Effect.provide(Layer.provide(PlanWriterLive, layer)),
          );
          expect(bodies).toEqual([...expected]);
          expect(spent).toMatchObject([{ person: sam.person, purpose: golden.purpose }]);
          const { parts, value } = yield* answered(golden);
          expect<unknown>(written).toEqual([
            ...Arr.map(parts, (part) => ({ _tag: 'Part', part })),
            { _tag: 'Done', model: 'claude-haiku-5-5', value },
          ]);
        }).pipe(Effect.orDie, scoped));
    }
  }
});
