import { describe, expect, it } from 'bun:test';
import { SpendLedger, type SpendPurpose } from '@gloups/domain/Ai/SpendLedger';
import { Array as Arr, Deferred, Effect, Fiber, Layer, Metric, Record as Rec, Schema, Stream } from 'effect';

import { type Call, rounds } from '../../src/engine/rounds.ts';
import { defineTool } from '../../src/engine/tool-schema.ts';
import { GEMMA, workersAiLayer } from '../../src/engine/workers-ai.ts';
import { PURPOSES } from '../golden/golden.ts';
import { json } from '../provider-stub.ts';
import { breaksOff, breaksWith, calls, clientOf, gemma, refuses, says, saysNoUsage } from '../workers-ai-stub.ts';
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
          options: { returnRawResponse: true, signal: expect.any(AbortSignal) },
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
          { role: 'assistant', tool_calls: [{ id: 'a', function: { name: 'croissant', arguments: '{"names":["x"]}' } }] },
          { role: 'tool', tool_call_id: 'a', content: "Erreur: aucun outil ne s'appelle ainsi. Outils: lookup" },
          // Sent back as it was written, a server that reads it would refuse the whole request.
          { role: 'assistant', tool_calls: [{ id: 'b', function: { name: 'lookup', arguments: '{}' } }] },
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

  for (const input of ['{"food":"ri', '["riz"]', '12', '']) {
    it(`is sent back an empty object in place of ${input === '' ? 'nothing' : input}`, () =>
      Effect.gen(function* () {
        const { asked, layer } = gemma(calls({ ...rice, input }, 'length'), says('Du riz.'));
        yield* rounds(call).pipe(Stream.runDrain, Effect.provide(layer));
        expect(asked[1]?.input).toMatchObject({
          messages: [{}, {}, { tool_calls: [{ function: { arguments: '{}' } }] }, { role: 'tool' }],
        });
      }).pipe(scoped));
  }

  it('is told to stop when who asked goes before its first word', () =>
    Effect.gen(function* () {
      const asked = yield* Deferred.make<AbortSignal>();
      const client = clientOf((_model, _input, options) => {
        Deferred.doneUnsafe(asked, Effect.succeed((options as { readonly signal: AbortSignal }).signal));
        return Promise.withResolvers<never>().promise;
      });
      const ledger = Layer.succeed(SpendLedger, { record: () => Effect.void });
      const waiting = yield* rounds(call).pipe(
        Stream.runDrain,
        Effect.provide(Layer.merge(workersAiLayer(client), ledger)),
        Effect.forkChild,
      );
      const signal = yield* Deferred.await(asked);
      expect(signal.aborted).toBe(false);
      yield* Fiber.interrupt(waiting);
      expect(signal.aborted).toBe(true);
    }).pipe(scoped));

  it('is not counted as free when it leaves out what it used', () =>
    Effect.gen(function* () {
      const { layer, spent } = gemma(saysNoUsage('Du riz.'));
      const metrics = yield* rounds(call).pipe(
        Stream.runDrain,
        Effect.andThen(Metric.snapshot),
        Effect.provide(layer),
        Effect.provideService(Metric.MetricRegistry, new Map()),
      );
      expect(spent).toEqual([]);
      const ended = Arr.filter(metrics, ({ id }) => id === 'gloups_api_model_rounds_total');
      expect(ended).toMatchObject([{ attributes: { reason: 'stop', usage: 'missing' } }]);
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

describe('a call Gemma wrote as words', () => {
  const Q = '<|"|>';
  const heard: unknown[] = [];
  const plate = defineTool({
    name: 'show_plate',
    description: 'Montre une assiette.',
    input: Schema.Struct({ title: Schema.String, kcal: Schema.Finite, items: Schema.Array(Schema.Struct({ name: Schema.String })) }),
    run: (input) => Effect.sync(() => heard.push(input)).pipe(Effect.as('Montré.')),
  });
  const cut = (text: string, size: number) => Arr.map(Arr.chunksOf(Arr.fromIterable(text), size), (some) => Arr.join(some, ''));
  const words = (said: Iterable<{ readonly _tag: string }>) =>
    Arr.join(Arr.map(Arr.fromIterable(said), (one) => ('delta' in one ? String(one.delta) : '')), '');
  const written = `show_plate{items:[{name:${Q}Riz, "blanc": {bio}${Q}}],kcal:620,title:${Q}Ton dîner${Q}}`;

  for (const size of [1, 3, 7, 400]) {
    for (const opening of ['call:', '']) {
      it(`is run, and none of it is read, ${size} at a time ${opening === '' ? 'without' : 'with'} its opening`, () =>
        Effect.gen(function* () {
          heard.length = 0;
          const text = `Voici une idée.\n\n${opening}${written}`;
          const { asked, layer } = gemma(says(...cut(text, size)), says('Bon appétit.'));
          const said = yield* rounds({ ...call, tools: [lookUp, plate] }).pipe(Stream.runCollect, Effect.provide(layer));
          expect(heard).toEqual([{ items: [{ name: 'Riz, "blanc": {bio}' }], kcal: 620, title: 'Ton dîner' }]);
          expect(words(said)).toBe('Voici une idée.\n\nBon appétit.');
          expect(asked).toHaveLength(2);
        }).pipe(scoped));
    }
  }

  it('is run twice when it wrote two', () =>
    Effect.gen(function* () {
      const two = `lookup{food:${Q}riz${Q}}lookup{food:${Q}thon${Q}}`;
      const { asked, layer } = gemma(says(two), says('Voilà.'));
      yield* rounds(call).pipe(Stream.runDrain, Effect.provide(layer));
      expect(json(asked[1]?.input['messages'])).toContain('riz: 130 kcal');
      expect(json(asked[1]?.input['messages'])).toContain('thon: 130 kcal');
    }).pipe(scoped));

  it('is told to the model when it cannot be read', () =>
    Effect.gen(function* () {
      const { asked, layer } = gemma(says('lookup{food:'), says('Voilà.'));
      const said = yield* rounds(call).pipe(Stream.runCollect, Effect.provide(layer));
      expect(words(said)).toBe('Voilà.');
      expect(json(asked[1]?.input['messages'])).toContain('Erreur');
    }).pipe(scoped));

  for (const text of ['Tu peux faire un lookup.', 'call me, show_', 'Le riz: 130 kcal {environ}.']) {
    it(`is not seen in "${text}"`, () =>
      Effect.gen(function* () {
        const { asked, layer } = gemma(says(...cut(text, 3)));
        const said = yield* rounds({ ...call, tools: [lookUp, plate] }).pipe(Stream.runCollect, Effect.provide(layer));
        expect(words(said)).toBe(text);
        expect(asked).toHaveLength(1);
      }).pipe(scoped));
  }

  for (const prefix of [
    'thought\n<channel|>',
    '<channel|>',
    'thought\n',
    '<|channel>thought\n<channel|>',
    'thought\r\n<channel|>',
    'thought\n\n<channel|>\n',
    "thought\n- L'utilisateur a demandé une assiette.\n- Je lui propose un dîner.<channel|>",
    '<|channel>thought\nInternal reasoning before answering.\n<channel|>\n',
  ]) {
    for (const size of [1, 3, 7, 400]) {
      it(`strips leading ${json(prefix)} ${size} at a time`, () =>
        Effect.gen(function* () {
          const { layer } = gemma(says(...cut(`${prefix}Bon appétit.`, size)));
          const said = yield* rounds({ ...call, tools: [] }).pipe(Stream.runCollect, Effect.provide(layer));
          expect(words(said)).toBe('Bon appétit.');
        }).pipe(scoped));
    }
  }

  it('strips a thought block before a leaked tool call', () =>
    Effect.gen(function* () {
      heard.length = 0;
      const { asked, layer } = gemma(
        says(...cut(`thought\nJe prépare la carte.<channel|>call:${written}`, 5)),
        says('thought\nLe repas est équilibré.<channel|>Bon appétit.'),
      );
      const said = yield* rounds({ ...call, tools: [lookUp, plate] }).pipe(Stream.runCollect, Effect.provide(layer));
      expect(heard).toEqual([{ items: [{ name: 'Riz, "blanc": {bio}' }], kcal: 620, title: 'Ton dîner' }]);
      expect(words(said)).toBe('Bon appétit.');
      expect(asked).toHaveLength(2);
    }).pipe(scoped));

  it('leaves empty words when the round holds only a thought block', () =>
    Effect.gen(function* () {
      const { layer } = gemma(says('thought\nRien à ajouter.', '<channel|>'));
      const said = yield* rounds(call).pipe(Stream.runCollect, Effect.provide(layer));
      expect(said.at(-1)).toEqual({ _tag: 'End', text: '', model: GEMMA });
    }).pipe(scoped));

  for (const text of ['thoughtful choice.', 'thought', 'Just a thought\nNext line.', '\nStarts with a break.']) {
    it(`keeps real words intact: ${json(text)}`, () =>
      Effect.gen(function* () {
        const { layer } = gemma(says(...cut(text, 3)));
        const said = yield* rounds({ ...call, tools: [] }).pipe(Stream.runCollect, Effect.provide(layer));
        expect(words(said)).toBe(text);
      }).pipe(scoped));
  }
});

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

  const [ofBinding, ofApi] = shapesOf(4006, usedUp);
  for (const [name, error, code] of [
    ['of the chat format', { error: { message: 'Internal server error', type: 'InternalServerError', code: 500 } }, 'ai_overloaded'],
    ['of the chat format, once all is spent', { error: { message: usedUp } }, 'ai_used_up'],
    ['of the binding', ofBinding, 'ai_used_up'],
    ['of the API', ofApi, 'ai_used_up'],
  ] as const) {
    it(`midway, ${name}, is not taken for the end of the answer`, () =>
      Effect.gen(function* () {
        const { asked, code: read } = yield* refusal(breaksWith('Du', error ?? {}));
        expect({ asked, code: read }).toEqual({ asked: 1, code });
      }).pipe(scoped));
  }

  it('is not read in the words of an answer', () =>
    Effect.gen(function* () {
      const words = '{"error":"daily free allocation","errors":[{}],"internalCode":1}';
      const { layer } = gemma(breaksWith(words, { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], error: null }));
      const said = yield* rounds(call).pipe(Stream.runCollect, Effect.provide(layer));
      expect(said.at(-1)).toMatchObject({ _tag: 'End', text: words });
    }).pipe(scoped));

  it('of the connection, midway, reads as ai_overloaded', () =>
    Effect.gen(function* () {
      const body = new ReadableStream({ pull: (controller) => controller.error(new Error('Network connection lost')) });
      const { code } = yield* refusal(new Response(body));
      expect(code).toBe('ai_overloaded');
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
