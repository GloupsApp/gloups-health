import { describe, expect, it } from 'bun:test';
import { BatchAnswer } from '@gloups/domain/Ai/BatchAnswer';
import { Estimation } from '@gloups/domain/Ai/Estimation';
import { MealIdeas, WeekAnswer } from '@gloups/domain/Ai/MealIdea';
import { TipAnswer } from '@gloups/domain/Ai/TipAnswer';
import { Array as Arr, Effect, Record as Rec, Schema, Stream, String as Str } from 'effect';

import { jsonSystem } from '../../src/engine/ask.ts';
import { rounds } from '../../src/engine/rounds.ts';
import type { ModelTool } from '../../src/engine/tool-schema.ts';
import { cases } from '../golden/cases.ts';
import { type GoldenCase, goldenRequests, languagesOf } from '../golden/golden.ts';
import { replyTo } from '../provider-stub.ts';
import { engine, sam, scoped } from './engine.ts';

/*
 * What each feature said to the engine is read back from the requests kept for
 * it, then said to this one. The prompts themselves are the features' to prove.
 */

const Block = Schema.Union([
  Schema.Struct({ type: Schema.Literal('text'), text: Schema.String }),
  Schema.Struct({
    type: Schema.Literal('image'),
    source: Schema.Struct({
      media_type: Schema.Literals(['image/jpeg', 'image/png', 'image/webp']),
      data: Schema.Uint8ArrayFromBase64,
    }),
  }),
  Schema.Struct({ type: Schema.Literal('tool_use') }),
  Schema.Struct({ type: Schema.Literal('tool_result'), tool_use_id: Schema.String, content: Schema.String }),
]);

const Request = Schema.fromJsonString(
  Schema.Struct({
    system: Schema.Array(Schema.Struct({ text: Schema.String })),
    messages: Schema.Array(Schema.Struct({ content: Schema.Array(Block) })),
    tools: Schema.Struct({
      name: Schema.String,
      description: Schema.String,
      input_schema: Schema.Record(Schema.String, Schema.Unknown),
    }).pipe(Schema.Array, Schema.optionalKey),
  }),
);

const read = Effect.fnUntraced(function* (requests: readonly string[]) {
  const all = yield* Effect.forEach(requests, (request) => Schema.decodeEffect(Request)(request), { concurrency: 1 });
  const blocks = Arr.flatMap(all, ({ messages }) => Arr.flatMap(messages, ({ content }) => content));
  const results = Rec.fromEntries(
    Arr.flatMap(blocks, (block) => (block.type === 'tool_result' ? [[block.tool_use_id, block.content] as const] : [])),
  );
  const image = Arr.flatMap(blocks, (block) => (block.type === 'image' ? [block.source] : []))[0];
  return {
    image: image === undefined ? undefined : { data: image.data, mediaType: image.media_type },
    system: all[0]?.system[0]?.text ?? '',
    text: Arr.flatMap(blocks, (block) => (block.type === 'text' ? [block.text] : []))[0] ?? '',
    tools: Arr.map(
      all[0]?.tools ?? [],
      ({ description, input_schema: parameters, name }): ModelTool => ({
        name,
        description,
        parameters,
        run: (_, callId) => Effect.succeed(results[callId] ?? 'no such call'),
      }),
    ),
  };
});

const limits = ({ call }: GoldenCase) =>
  call === 'coach' ? { max: 6, mustAnswer: false } : { max: 3, mustAnswer: true };

describe('the requests of today, byte for byte', () => {
  for (const golden of cases) {
    for (const language of languagesOf(golden)) {
      const id = `${golden.name}.${language}` as const;
      it(id, () =>
        Effect.gen(function* () {
          const expected = yield* goldenRequests(id);
          const { bodies, layer } = yield* engine(Arr.map(golden.answers, replyTo));
          const said = yield* read(expected);
          yield* rounds({
            ...said,
            ...limits(golden),
            caller: { ...sam, language },
            effort: golden.purpose === 'photo' ? 'medium' : 'low',
            purpose: golden.purpose,
          }).pipe(Stream.runDrain, Effect.provide(layer));
          expect(bodies).toEqual([...expected]);
        }).pipe(scoped));
    }
  }
});

describe('the shape of an answer, as the prompt spells it', () => {
  it.each([
    ['text-bare', Estimation],
    ['correction-text', Estimation],
    ['tips-bare', TipAnswer],
    ['ideas-bare', MealIdeas],
    ['week-bare', WeekAnswer],
    ['batch-bare', BatchAnswer],
  ] as const)('%s', (name, answer) =>
    Effect.gen(function* () {
      const requests = yield* goldenRequests(`${name}.fr`);
      const { system } = yield* read(requests);
      const [prompt] = Str.split(system, '\n\nRéponds uniquement avec un objet JSON');
      expect(jsonSystem({ answer, system: prompt })).toBe(system);
    }).pipe(Effect.runPromise),
  );
});
