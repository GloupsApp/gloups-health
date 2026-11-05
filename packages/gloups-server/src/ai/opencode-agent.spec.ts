import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { Effect, Redacted } from 'effect';
import { z } from 'zod';
import { defineAgentTool, type AgentRequest } from './agent.service';
import { AiProviderError } from './errors';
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
});

const request: AgentRequest = { system: 'Estime.', text: 'un œuf', schema: {}, effort: 'low' };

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

  it('answers null when the model does not write JSON', async () => {
    reset(answer('pas du JSON'));
    const result = await Effect.runPromise(agent.run(request));

    expect(result.parsed).toBeNull();
  });

  it('runs a tool and sends its result back before answering', async () => {
    reset(toolCall, answer('{"kcal":130}'));
    const looked: string[] = [];
    const lookup = defineAgentTool({
      name: 'lookup',
      description: 'Cherche un aliment.',
      input: { food: z.string() },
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
      input: { food: z.string() },
      handler: () => Effect.succeed('130 kcal'),
    });
    await Effect.runPromise(agent.run({ ...request, tools: [lookup] }));

    expect(calls).toHaveLength(3);
    expect(calls[2]?.body.tool_choice).toBe('none');
  });

  it('turns a refusal into a provider error', async () => {
    reset();
    failure = 400;
    const error = await Effect.runPromise(Effect.flip(agent.run(request)));

    expect(error).toBeInstanceOf(AiProviderError);
  });

  it('is unavailable without a key', () => {
    const missing = makeOpenCodeAgent({ apiKey: Redacted.make(''), apiUrl: 'http://127.0.0.1', model: 'stub' });

    expect(missing.available()).toBe(false);
    expect(agent.available()).toBe(true);
  });
});
