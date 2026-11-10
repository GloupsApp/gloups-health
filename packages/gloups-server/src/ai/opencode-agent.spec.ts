import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { Effect, Redacted, Schema } from 'effect';
import { defineAgentTool, type AgentRequest } from './agent';
import { AiUnavailable } from '../shared/domain/refusals';
import { AiProviderError } from './errors';
import { languageInstruction } from './language-instruction';
import { makeOpenCodeAgent } from './opencode-agent';

type Delta = Record<string, unknown>;

const chunk = (delta: Delta, finish: string | null = null) =>
  `data: ${JSON.stringify({
    id: 'chunk',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'stub',
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;

const answer = (...parts: string[]) => [
  ...parts.map((content) => chunk({ role: 'assistant', content })),
  chunk({}, 'stop'),
];

const toolCall = [
  chunk({
    role: 'assistant',
    tool_calls: [
      { index: 0, id: 'call-1', type: 'function', function: { name: 'lookup', arguments: '{"food":"riz"}' } },
    ],
  }),
  chunk({}, 'tool_calls'),
];

const toolCallAfterWords = [chunk({ role: 'assistant', content: 'Je regarde' }), ...toolCall];

let replies: string[][] = [];
let failure: number | null = null;
const calls: { headers: Headers; body: Record<string, unknown> }[] = [];

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(request) {
    calls.push({ headers: request.headers, body: (await request.json()) as Record<string, unknown> });
    if (failure !== null) return Response.json({ error: { message: 'refused' } }, { status: failure });
    const reply = replies.shift() ?? answer('{}');
    return new Response(`${reply.join('')}data: [DONE]\n\n`, {
      headers: { 'content-type': 'text/event-stream' },
    });
  },
});

const agent = makeOpenCodeAgent({
  apiKey: Redacted.make('synthetic-key'),
  apiUrl: `http://127.0.0.1:${server.port}`,
  model: 'stub-model',
  concurrency: 4,
});

const request: AgentRequest = { system: 'Estime.', text: 'un œuf', schema: {}, effort: 'low', language: 'fr' };

function reset(...next: string[][]) {
  replies = next;
  failure = null;
  calls.length = 0;
}

describe('makeOpenCodeAgent', () => {
  beforeAll(() => reset());
  afterAll(() => server.stop(true));

  it('names itself and gives each call its own session', async () => {
    reset(answer('{"a":1}'), answer('{"a":2}'));
    await Effect.runPromise(agent.run(request));
    await Effect.runPromise(agent.run(request));

    const [first, second] = calls.map(({ headers }) => headers);
    expect(first?.get('user-agent')).toBe('gloups-api/1.0');
    expect(first?.get('x-opencode-session')).toBeTruthy();
    expect(first?.get('x-opencode-session')).not.toBe(second?.get('x-opencode-session'));
  });

  it('asks for the shape in the prompt, at the effort requested', async () => {
    reset(answer('{}'));
    await Effect.runPromise(agent.run({ ...request, schema: { title: 'estimation' } }));

    expect(calls[0]?.body.response_format).toBeUndefined();
    expect(calls[0]?.body.reasoning_effort).toBe('low');
    expect(JSON.stringify(calls[0]?.body.messages)).toContain('estimation');
  });

  it('hands over each delta and parses the whole answer', async () => {
    reset(answer('{"items"', ':[1]}'));
    const deltas: string[] = [];
    const result = await Effect.runPromise(
      agent.stream(request, (delta) => Effect.sync(() => void deltas.push(delta))),
    );

    expect(deltas).toEqual(['{"items"', ':[1]}']);
    expect(result).toEqual({ parsed: { items: [1] }, model: 'stub-model' });
  });

  it('tries once more when the answer is not JSON', async () => {
    reset(answer('pas du JSON'), answer('{"a":1}'));
    const result = await Effect.runPromise(agent.run(request));

    expect(result.parsed).toEqual({ a: 1 });
    expect(calls).toHaveLength(2);
  });

  it('gives up after one more try', async () => {
    reset(answer('pas du JSON'), answer('toujours pas'));
    const result = await Effect.runPromise(agent.run(request));

    expect(result.parsed).toBeNull();
    expect(calls).toHaveLength(2);
  });

  it('keeps a tool call written out as text away from a streaming reader', async () => {
    reset(answer('<tool_call>', '{"name":"ciqual"}'), answer('{"items"', ':[1]}'));
    const deltas: string[] = [];
    await Effect.runPromise(agent.stream(request, (delta) => Effect.sync(() => void deltas.push(delta))));

    expect(deltas).toEqual(['{"items"', ':[1]}']);
  });

  it('holds a conversation: tools, then an answer in plain words', async () => {
    reset(toolCallAfterWords, answer('Voilà'));
    const events: unknown[] = [];
    const lookup = defineAgentTool({
      name: 'lookup',
      description: 'Cherche un aliment.',
      input: { food: Schema.String },
      handler: () => Effect.succeed('130 kcal'),
    });
    const result = await Effect.runPromise(
      agent.converse(
        { system: 'Coach', text: 'Que manger ?', tools: [lookup], maxTurns: 6, effort: 'low', language: 'fr' },
        (event) => Effect.sync(() => void events.push(event)),
      ),
    );

    expect(result.text).toBe('Voilà');
    expect(events).toEqual(['Je regarde', null, { tool: 'lookup' }, 'Voilà']);
  });

  it('answers nothing when a conversation runs out of turns', async () => {
    reset(toolCall, toolCall);
    const lookup = defineAgentTool({
      name: 'lookup',
      description: 'Cherche un aliment.',
      input: { food: Schema.String },
      handler: () => Effect.succeed('130 kcal'),
    });
    const result = await Effect.runPromise(
      agent.converse(
        { system: 'Coach', text: 'Que manger ?', tools: [lookup], maxTurns: 2, effort: 'low', language: 'fr' },
        () => Effect.void,
      ),
    );

    expect(result.text).toBe('');
    expect(calls).toHaveLength(2);
  });

  it('lets a coach tool ask the model while every permit is taken', async () => {
    const narrow = makeOpenCodeAgent({
      apiKey: Redacted.make('synthetic-key'),
      apiUrl: `http://127.0.0.1:${server.port}`,
      model: 'stub-model',
      concurrency: 1,
    });
    reset(toolCall, answer('{"a":1}'), answer('Voilà'));
    const lookup = defineAgentTool({
      name: 'lookup',
      description: 'Cherche un aliment.',
      input: { food: Schema.String },
      handler: () => narrow.run(request).pipe(Effect.as('fait')),
    });
    const result = await Effect.runPromise(
      narrow.converse(
        { system: 'Coach', text: 'Note ça', tools: [lookup], maxTurns: 3, effort: 'low', language: 'fr' },
        () => Effect.void,
      ),
    );

    expect(result.text).toBe('Voilà');
  });

  it('runs a tool and sends its result back before answering', async () => {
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
    const result = await Effect.runPromise(agent.run({ ...request, tools: [lookup] }));

    expect(looked).toEqual(['riz']);
    expect(result.parsed).toEqual({ kcal: 130 });
    expect(JSON.stringify(calls[1]?.body.messages)).toContain('130 kcal');
  });

  it('stops offering tools on the last turn', async () => {
    reset(toolCall, toolCall, answer('{}'));
    const lookup = defineAgentTool({
      name: 'lookup',
      description: 'Cherche un aliment.',
      input: { food: Schema.String },
      handler: () => Effect.succeed('130 kcal'),
    });
    await Effect.runPromise(agent.run({ ...request, tools: [lookup] }));

    expect(calls).toHaveLength(3);
    expect(calls[2]?.body.tool_choice).toBe('none');
  });

  const systemOf = (call: (typeof calls)[number] | undefined) =>
    (call?.body.messages as { role: string; content: string }[] | undefined)?.find(
      (message) => message.role === 'system',
    )?.content;

  it('keeps the French system prompt byte for byte', async () => {
    reset(answer('{"a":1}'));
    await Effect.runPromise(agent.run({ ...request, schema: { type: 'object' } }));

    expect(systemOf(calls[0])).toBe(
      'Estime.\n\nRéponds uniquement avec un objet JSON conforme à ce schéma, sans bloc de code:\n{"type":"object"}',
    );
  });

  it('asks for English at the very end, after the prompt and its schema', async () => {
    reset(answer('{"a":1}'), answer('{"a":1}'));
    await Effect.runPromise(agent.run({ ...request, schema: { type: 'object' } }));
    await Effect.runPromise(agent.run({ ...request, schema: { type: 'object' }, language: 'en' }));

    const french = systemOf(calls[0]) ?? '';
    expect(systemOf(calls[1])).toBe(`${french}${languageInstruction('en')}`);
  });

  it('asks a conversation for English after its own prompt, and leaves French alone', async () => {
    reset(answer('Voilà'), answer('Here'));
    const conversation = { system: 'Coach', text: 'Que manger ?', tools: [], maxTurns: 1, effort: 'low' as const };
    await Effect.runPromise(agent.converse({ ...conversation, language: 'fr' }, () => Effect.void));
    await Effect.runPromise(agent.converse({ ...conversation, language: 'en' }, () => Effect.void));

    expect(systemOf(calls[0])).toBe('Coach');
    expect(systemOf(calls[1])).toBe(`Coach${languageInstruction('en')}`);
  });

  it('turns a refusal into a provider error', async () => {
    reset();
    failure = 400;
    const error = await Effect.runPromise(Effect.flip(agent.run(request)));

    expect(error).toBeInstanceOf(AiProviderError);
  });

  it('reads the cap on the subscription as a limit the person can be told about', async () => {
    reset();
    failure = 429;
    const error = await Effect.runPromise(Effect.flip(agent.run(request)));

    expect(error).toBeInstanceOf(AiUnavailable);
  });

  it('is unavailable without a key', () => {
    const missing = makeOpenCodeAgent({
      apiKey: Redacted.make(''),
      apiUrl: 'http://127.0.0.1',
      model: 'stub',
      concurrency: 4,
    });

    expect(missing.available()).toBe(false);
    expect(agent.available()).toBe(true);
  });
});
