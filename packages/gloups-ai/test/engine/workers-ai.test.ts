import { describe, expect, it } from 'bun:test';
import { SpendLedger, type SpendPurpose } from '@gloups/domain/Ai/SpendLedger';
import { Array as Arr, Effect, Layer, Metric, Record as Rec, Schema, Stream } from 'effect';

import { type Call, rounds } from '../../src/engine/rounds.ts';
import { defineTool } from '../../src/engine/tool-schema.ts';
import { GEMMA, workersAiLayer } from '../../src/engine/workers-ai.ts';
import { PURPOSES } from '../golden/golden.ts';
import { breaksOff, calls, clientOf, gemma, refuses, says } from '../workers-ai-stub.ts';
import { sam, scoped } from './engine.ts';

const lookUp = defineTool({
  name: 'lookup',
  description: 'Cherche un aliment.',
  input: Schema.Struct({ food: Schema.String }),
  run: ({ food }) => Effect.succeed(`${food}: 130 kcal`),
});
const call: Call = {
  caller: { ...sam, language: 'en' },
  effort: 'low',
  max: 3,
  mustAnswer: false,
  purpose: 'coach',
  system: 'Tu es le coach.',
  text: 'Que manger ?',
  tools: [lookUp],
};
const rice = { id: 'a', name: 'lookup', input: '{"food":"riz"}' };

describe('Gemma', () => {
  it('is asked without thinking aloud, for a streamed answer that says what it used', () =>
    Effect.gen(function* () {
      const { asked, layer } = gemma(says('Du ', 'riz.'));
      const said = yield* rounds({ ...call, tools: [] }).pipe(Stream.runCollect, Effect.provide(layer));
      expect(asked).toEqual([
        {
          model: GEMMA,
          input: {
            messages: [
              { role: 'system', content: expect.stringMatching(/^Tu es le coach\.\n\n/) },
              { role: 'user', content: 'Que manger ?' },
            ],
            chat_template_kwargs: { enable_thinking: false },
            max_tokens: 3000,
            stream: true,
            stream_options: { include_usage: true },
            temperature: 0.2,
          },
          options: { returnRawResponse: true },
        },
      ]);
      expect(said.at(-1)).toEqual({ _tag: 'End', text: 'Du riz.', model: GEMMA });
    }).pipe(scoped));

  it('has the room each feature needs', () =>
    Effect.gen(function* () {
      const lengths = yield* Effect.forEach(
        PURPOSES,
        (purpose: SpendPurpose) => {
          const { asked, layer } = gemma(says('{}'));
          return rounds({ ...call, purpose }).pipe(
            Stream.runDrain,
            Effect.provide(layer),
            Effect.map(() => [purpose, asked[0]?.input] as const),
          );
        },
        { concurrency: 1 },
      );
      expect(Rec.fromEntries(lengths)).toMatchObject({
        macros: { max_tokens: 300 },
        tips: { max_tokens: 1500 },
        text: { max_tokens: 3000 },
        photo: { max_tokens: 3000 },
        correction: { max_tokens: 3000 },
        coach: { max_tokens: 3000 },
        ideas: { max_tokens: 6000 },
        'batch-swap': { max_tokens: 6000 },
        batch: { max_tokens: 12_000 },
        week: { max_tokens: 16_000 },
      });
    }).pipe(scoped));

  it('is told of a tool it made up, and of an input that cannot be read, then goes on', () =>
    Effect.gen(function* () {
      const { asked, layer } = gemma(
        calls({ id: 'a', name: 'croissant', input: '{"names":["x"]}' }),
        calls({ id: 'b', name: 'lookup', input: '{"food":' }),
        says('Du riz.'),
      );
      const said = yield* rounds(call).pipe(Stream.runCollect, Effect.provide(layer));
      expect(asked[2]?.input).toMatchObject({
        messages: [
          { role: 'system' },
          { role: 'user' },
          { role: 'assistant' },
          { role: 'tool', tool_call_id: 'a', content: "Erreur: aucun outil ne s'appelle ainsi. Outils: lookup" },
          { role: 'assistant' },
          { role: 'tool', tool_call_id: 'b', content: expect.stringMatching(/^Erreur: /) },
        ],
      });
      expect(said.at(-1)).toEqual({ _tag: 'End', text: 'Du riz.', model: GEMMA });
    }).pipe(scoped));

  it('runs no tool of an answer that ran out of room', () =>
    Effect.gen(function* () {
      const { asked, layer } = gemma(calls(rice, 'length'), says('Du riz.'));
      yield* rounds(call).pipe(Stream.runDrain, Effect.provide(layer));
      expect(asked[1]?.input).toMatchObject({
        messages: [{}, {}, {}, { role: 'tool', content: "Erreur: ta réponse a été coupée, rien n'a été fait." }],
      });
    }).pipe(scoped));

  it('is counted at its list price, whose neurons are the ones it says', () =>
    Effect.gen(function* () {
      const { layer, spent } = gemma(says('Du riz.'));
      const metrics = yield* rounds(call).pipe(
        Stream.runDrain,
        Effect.andThen(Metric.snapshot),
        Effect.provide(layer),
        Effect.provideService(Metric.MetricRegistry, new Map()),
      );
      expect(spent).toMatchObject([{ model: GEMMA, inputTokens: 2393, outputTokens: 41, cachedTokens: 0 }]);
      expect((spent[0]?.costUsd ?? 0) / 0.000_011).toBeCloseTo(22.87, 1);
      const operations = Arr.filter(metrics, ({ id }) => id === 'gloups_api_dependency_operations_total');
      expect(operations).toMatchObject([{ attributes: { provider: 'cloudflare', outcome: 'ok' } }]);
    }).pipe(scoped));
});

/** Why a call failed, and how many times the model was asked. */
const refusal = Effect.fnUntraced(function* (answer: Response) {
  const { asked, layer, spent } = gemma(answer);
  const { code } = yield* rounds(call).pipe(Stream.runDrain, Effect.flip, Effect.provide(layer));
  return { asked: asked.length, code, spent: spent.length };
});

/** A refusal as a Worker's binding says it, and as the API does over HTTP. */
const shapesOf = (internalCode: number, message: string) => [
  { name: 'AiError', internalCode, message },
  { success: false, errors: [{ code: internalCode, message }] },
];

describe('a refusal of Workers AI', () => {
  const usedUp =
    "AiError: AiError: you have used up your daily free allocation of 10,000 neurons, please upgrade to Cloudflare's Workers Paid plan if you would like to continue usage.";
  for (const [status, internalCode, message, code] of [
    [429, 4006, usedUp, 'ai_used_up'],
    [429, 3036, 'You have used up your daily free allocation of 10,000 neurons.', 'ai_used_up'],
    [429, 3040, 'Capacity temporarily exceeded, please try again.', 'ai_rate_limited'],
    [401, 10_000, 'Authentication error', 'ai_credential_invalid'],
    [403, 5035, 'Not available on this plan', 'ai_credential_invalid'],
    [408, 3007, 'Request timeout', 'ai_overloaded'],
    [413, 3006, 'Request is too large', 'ai_failed'],
    [500, 3043, 'Internal server error', 'ai_overloaded'],
    [503, 3043, 'Internal server error', 'ai_overloaded'],
  ] as const) {
    for (const body of shapesOf(internalCode, message)) {
      it(`with status ${status} and code ${internalCode} reads as ${code}, and is not tried again`, () =>
        Effect.gen(function* () {
          const refused = yield* refusal(refuses(status, body));
          expect(refused).toEqual({ asked: 1, code, spent: 0 });
        }).pipe(scoped));
    }
  }

  it('that stops midway is not taken for an answer', () =>
    Effect.gen(function* () {
      const { asked, code } = yield* refusal(breaksOff('Du'));
      expect({ asked, code }).toEqual({ asked: 1, code: 'ai_overloaded' });
    }).pipe(scoped));

  it('of the connection reads as ai_overloaded, and none of its words are kept', () =>
    Effect.gen(function* () {
      const client = clientOf(() => Promise.reject(new Error('Network connection lost: "un croissant"')));
      const ledger = Layer.succeed(SpendLedger, { record: () => Effect.void });
      const failure = yield* rounds(call).pipe(
        Stream.runDrain,
        Effect.flip,
        Effect.provide(Layer.merge(workersAiLayer(client), ledger)),
      );
      expect(failure).toMatchObject({ code: 'ai_overloaded' });
    }).pipe(scoped));
});
