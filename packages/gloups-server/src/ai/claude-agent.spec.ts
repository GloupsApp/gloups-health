import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Redacted, Result, Schema } from 'effect';
import { defineAgentTool, type AgentRequest } from './agent';
import { AiUnavailable } from '../shared/domain/refusals';
import { AiProviderError } from './errors';
import { languageInstruction } from './language-instruction';
import { makeClaudeAgent } from './claude-agent';
import { streamItems } from '../logging/infrastructure/analysis/item-stream';

const encodeJson = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));
const json = (value: unknown) => Result.getOrThrow(encodeJson(value));

const event = (type: string, data: Record<string, unknown>) => `event: ${type}\ndata: ${json({ type, ...data })}\n\n`;

const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

const opening = event('message_start', {
  message: {
    id: 'msg_stub',
    type: 'message',
    role: 'assistant',
    model: 'stub',
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage,
  },
});

const closing = (reason: 'end_turn' | 'tool_use') => [
  event('message_delta', { delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 5 } }),
  event('message_stop', {}),
];

const words = (index: number, ...parts: string[]) => [
  event('content_block_start', { index, content_block: { type: 'text', text: '' } }),
  ...Arr.map(parts, (text) => event('content_block_delta', { index, delta: { type: 'text_delta', text } })),
  event('content_block_stop', { index }),
];

const lookupCall = (index: number) => [
  event('content_block_start', {
    index,
    content_block: { type: 'tool_use', id: 'toolu_1', name: 'lookup', input: {} },
  }),
  event('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: '{"food":"riz"}' } }),
  event('content_block_stop', { index }),
];

const answer = (...parts: string[]) => [opening, ...words(0, ...parts), ...closing('end_turn')];

const toolCall = [opening, ...lookupCall(0), ...closing('tool_use')];

const toolCallAfterWords = [opening, ...words(0, 'Je regarde'), ...lookupCall(1), ...closing('tool_use')];

let replies: string[][] = [];
let failure: number | null = null;
const calls: { headers: Headers; body: Record<string, unknown> }[] = [];

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch(request) {
    return request.json().then((body) => {
      calls.push({ headers: request.headers, body: body as Record<string, unknown> });
      if (failure !== null) return Response.json({ error: { message: 'refused' } }, { status: failure });
      const reply = replies.shift() ?? answer('{}');
      return new Response(Arr.join(reply, ''), {
        headers: { 'content-type': 'text/event-stream' },
      });
    });
  },
});

const agent = makeClaudeAgent({
  apiKey: Redacted.make('synthetic-key'),
  apiUrl: `http://127.0.0.1:${server.port}`,
  model: 'stub-model',
  photoModel: 'stub-photo-model',
  concurrency: 4,
});

const request: AgentRequest = { system: 'Estime.', text: 'un œuf', schema: {}, effort: 'low', language: 'fr' };

function reset(...next: string[][]) {
  replies = next;
  failure = null;
  calls.length = 0;
}

describe('makeClaudeAgent', () => {
  beforeAll(() => reset());
  afterAll(() => server.stop(true));

  it('names itself and sends its key', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(answer('{"a":1}'));
        yield* agent.run(request);

        expect(calls[0]?.headers.get('user-agent')).toBe('gloups-api/1.0');
        expect(calls[0]?.headers.get('x-api-key')).toBe('synthetic-key');
      }),
    ));

  it('asks for the shape in the prompt, at the effort requested', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(answer('{}'), answer('{}'));
        yield* agent.run({ ...request, schema: { title: 'estimation' } });
        yield* agent.run({ ...request, effort: 'high' });

        expect(calls[0]?.body.output_config).toEqual({ effort: 'low' });
        expect(calls[1]?.body.output_config).toEqual({ effort: 'high' });
        expect(calls[0]?.body.model).toBe('stub-model');
        expect(calls[0]?.body.max_tokens).toBe(16_000);
        expect(calls[0]?.body.inference_geo).toBe('us');
        expect(json(calls[0]?.body.system)).toContain('estimation');
      }),
    ));

  it('sends a photo as an image, to the model that reads photos', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(answer('{}'));
        const result = yield* agent.run({ ...request, image: { base64: 'AAAA', mediaType: 'image/jpeg' } });

        expect(json(calls[0]?.body.messages)).toContain('"type":"image"');
        expect(calls[0]?.body.model).toBe('stub-photo-model');
        expect(result.model).toBe('stub-photo-model');
      }),
    ));

  it('hands over each delta and parses the whole answer', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(answer('{"items"', ':[1]}'));
        const deltas: (string | null)[] = [];
        const result = yield* agent.stream(request, (delta) => Effect.sync(() => void deltas.push(delta)));

        expect(deltas).toEqual(['{"items"', ':[1]}']);
        expect(result).toEqual({ parsed: { items: [1] }, model: 'stub-model' });
      }),
    ));

  it('tries once more when the answer is not JSON', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(answer('pas du JSON'), answer('{"a":1}'));
        const result = yield* agent.run(request);

        expect(result.parsed).toEqual({ a: 1 });
        expect(calls).toHaveLength(2);
      }),
    ));

  it('gives up after one more try', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(answer('pas du JSON'), answer('toujours pas'));
        const result = yield* agent.run(request);

        expect(result.parsed).toBeNull();
        expect(calls).toHaveLength(2);
      }),
    ));

  it('keeps a tool call written out as text away from a streaming reader', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(answer('<tool_call>', '{"name":"ciqual"}'), answer('{"items"', ':[1]}'));
        const deltas: (string | null)[] = [];
        yield* agent.stream(request, (delta) => Effect.sync(() => void deltas.push(delta)));

        expect(deltas).toEqual([null, '{"items"', ':[1]}']);
      }),
    ));

  it('tells a streaming reader the answer starts over before trying again', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(answer('{"items":[{"a":1},', '{"b"'), answer('{"items":[{"c":3}]}'));
        const items: unknown[] = [];
        const result = yield* agent.stream(
          request,
          streamItems('items', (item) => Effect.sync(() => void items.push(item))),
        );

        expect(result.parsed).toEqual({ items: [{ c: 3 }] });
        expect(items).toEqual([{ a: 1 }, { c: 3 }]);
      }),
    ));

  it('holds a conversation: tools, then an answer in plain words', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(toolCallAfterWords, answer('Voilà'));
        const events: unknown[] = [];
        const lookup = defineAgentTool({
          name: 'lookup',
          description: 'Cherche un aliment.',
          input: { food: Schema.String },
          handler: () => Effect.succeed('130 kcal'),
        });
        const result = yield* agent.converse(
          { system: 'Coach', text: 'Que manger ?', tools: [lookup], maxTurns: 6, effort: 'low', language: 'fr' },
          (event) => Effect.sync(() => void events.push(event)),
        );

        expect(result.text).toBe('Voilà');
        expect(events).toEqual(['Je regarde', null, { tool: 'lookup' }, 'Voilà']);
      }),
    ));

  it('answers nothing when a conversation runs out of turns', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(toolCall, toolCall);
        const lookup = defineAgentTool({
          name: 'lookup',
          description: 'Cherche un aliment.',
          input: { food: Schema.String },
          handler: () => Effect.succeed('130 kcal'),
        });
        const result = yield* agent.converse(
          { system: 'Coach', text: 'Que manger ?', tools: [lookup], maxTurns: 2, effort: 'low', language: 'fr' },
          () => Effect.void,
        );

        expect(result.text).toBe('');
        expect(calls).toHaveLength(2);
      }),
    ));

  it('lets a coach tool ask the model while every permit is taken', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const narrow = makeClaudeAgent({
          apiKey: Redacted.make('synthetic-key'),
          apiUrl: `http://127.0.0.1:${server.port}`,
          model: 'stub-model',
          photoModel: 'stub-photo-model',
          concurrency: 1,
        });
        reset(toolCall, answer('{"a":1}'), answer('Voilà'));
        const lookup = defineAgentTool({
          name: 'lookup',
          description: 'Cherche un aliment.',
          input: { food: Schema.String },
          handler: () => narrow.run(request).pipe(Effect.as('fait')),
        });
        const result = yield* narrow.converse(
          { system: 'Coach', text: 'Note ça', tools: [lookup], maxTurns: 3, effort: 'low', language: 'fr' },
          () => Effect.void,
        );

        expect(result.text).toBe('Voilà');
      }),
    ));

  it('runs a tool and sends its result back before answering', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(toolCall, answer('{"kcal":130}'));
        const looked: string[] = [];
        const lookup = defineAgentTool({
          name: 'lookup',
          description: 'Cherche un aliment.',
          input: { food: Schema.String },
          handler: ({ food }) =>
            Effect.sync(() => {
              looked.push(food);
              return '130 kcal';
            }),
        });
        const result = yield* agent.run({ ...request, tools: [lookup] });

        expect(looked).toEqual(['riz']);
        expect(result.parsed).toEqual({ kcal: 130 });
        expect(json(calls[1]?.body.messages)).toContain('130 kcal');
      }),
    ));

  it('asks for the answer on the last turn', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(toolCall, toolCall, answer('{}'));
        const lookup = defineAgentTool({
          name: 'lookup',
          description: 'Cherche un aliment.',
          input: { food: Schema.String },
          handler: () => Effect.succeed('130 kcal'),
        });
        yield* agent.run({ ...request, tools: [lookup] });

        expect(calls).toHaveLength(3);
        expect(json(calls[1]?.body.messages)).not.toContain('Réponds maintenant');
        expect(json(calls[2]?.body.messages)).toContain('Réponds maintenant');
        expect(calls[2]?.body.tools).toBeDefined();
      }),
    ));

  const systemOf = (call: (typeof calls)[number] | undefined) => {
    const blocks = call?.body.system as { text: string }[] | undefined;
    return blocks === undefined ? undefined : Arr.join(Arr.map(blocks, (block) => block.text), '');
  };

  it('keeps the French system prompt byte for byte', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(answer('{"a":1}'));
        yield* agent.run({ ...request, schema: { type: 'object' } });

        expect(systemOf(calls[0])).toBe(
          'Estime.\n\nRéponds uniquement avec un objet JSON conforme à ce schéma, sans bloc de code:\n{"type":"object"}',
        );
      }),
    ));

  it('asks the provider to cache the French prompt, and leaves the language out of it', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(answer('{"a":1}'));
        yield* agent.run({ ...request, language: 'en' });

        const blocks = calls[0]?.body.system as { text: string; cache_control?: unknown }[];
        expect(blocks).toHaveLength(2);
        expect(blocks[0]?.cache_control).toEqual({ type: 'ephemeral' });
        expect(blocks[1]?.cache_control ?? null).toBeNull();
        expect(blocks[1]?.text).toBe(languageInstruction('en'));
      }),
    ));

  it('asks for English at the very end, after the prompt and its schema', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(answer('{"a":1}'), answer('{"a":1}'));
        yield* agent.run({ ...request, schema: { type: 'object' } });
        yield* agent.run({ ...request, schema: { type: 'object' }, language: 'en' });

        const french = systemOf(calls[0]) ?? '';
        expect(systemOf(calls[1])).toBe(`${french}${languageInstruction('en')}`);
      }),
    ));

  it('asks a conversation for English after its own prompt, and leaves French alone', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset(answer('Voilà'), answer('Here'));
        const conversation = { system: 'Coach', text: 'Que manger ?', tools: [], maxTurns: 1, effort: 'low' as const };
        yield* agent.converse({ ...conversation, language: 'fr' }, () => Effect.void);
        yield* agent.converse({ ...conversation, language: 'en' }, () => Effect.void);

        expect(systemOf(calls[0])).toBe('Coach');
        expect(systemOf(calls[1])).toBe(`Coach${languageInstruction('en')}`);
      }),
    ));

  it('turns a refusal into a provider error', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset();
        failure = 400;
        const error = yield* agent.run(request).pipe(Effect.flip);

        expect(error).toBeInstanceOf(AiProviderError);
      }),
    ));

  it('reads a rate limit as a limit the person can be told about', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        reset();
        failure = 429;
        const error = yield* agent.run(request).pipe(Effect.flip);

        expect(error).toBeInstanceOf(AiUnavailable);
      }),
    ));

  it('is unavailable without a key', () => {
    const missing = makeClaudeAgent({
      apiKey: Redacted.make(''),
      apiUrl: 'http://127.0.0.1',
      model: 'stub',
      photoModel: 'stub',
      concurrency: 4,
    });

    expect(missing.available()).toBe(false);
    expect(agent.available()).toBe(true);
  });
});
