/** Workers AI, with no account: it speaks the streaming format of the real one, from a script. */
import type { LanguageModelClient } from '@alchemy.run/cloudflare/AI/LanguageModel';
import { type Spend, SpendLedger } from '@gloups/domain/Ai/SpendLedger';
import { Array as Arr, Effect, Layer } from 'effect';

import { workersAiLayer } from '../src/engine/workers-ai.ts';
import type { GoldenAnswer } from './golden/golden.ts';
import { json } from './provider-stub.ts';

/** What each round says it used: a typed meal, as the real one counted it. */
export const USED = { prompt_tokens: 2393, completion_tokens: 41, total_tokens: 2434, neurons: 22.87 } as const;

const frames = (...chunks: readonly object[]) => Arr.join(Arr.map(chunks, (chunk) => `data: ${json(chunk)}\n\n`), '');
const chunk = (delta: object, ...[ending]: [ending?: string]) => ({
  choices: [{ index: 0, delta, finish_reason: ending ?? null }],
});
const whole = (...chunks: readonly object[]) =>
  new Response(`${frames(...chunks, { choices: [], usage: USED })}data: [DONE]\n\n`);

/** An answer in words. */
export const says = (...parts: readonly string[]) =>
  whole(...Arr.map(parts, (content) => chunk({ content })), chunk({}, 'stop'));

/** A tool to call. Its input is text, as the model wrote it. */
export const calls = (tool: { readonly id: string; readonly name: string; readonly input: string }, ...[ending]: [ending?: string]) =>
  whole(
    chunk({ tool_calls: [{ index: 0, id: tool.id, type: 'function', function: { name: tool.name, arguments: tool.input } }] }),
    chunk({}, ending ?? 'tool_calls'),
  );

/** An answer that stops, and never says it was over. */
export const breaksOff = (content: string) => new Response(frames(chunk({ content })));

/** An answer that goes wrong once it began: its status was 200 already. */
export const breaksWith = (content: string, ...[error]: [error: object]) =>
  new Response(`${frames(chunk({ content }), error)}data: [DONE]\n\n`);

/** A whole answer that leaves out what it used. */
export const saysNoUsage = (content: string) =>
  new Response(`${frames(chunk({ content }), chunk({}, 'stop'))}data: [DONE]\n\n`);

export const refuses = (status: number, ...[body]: [body: object]) => Response.json(body, { status });

/** What the provider said in a golden case. */
export const answerTo = (answer: GoldenAnswer) => {
  if ('text' in answer) return says(answer.text);
  const { before, tool } = answer;
  return whole(
    ...(before === undefined ? [] : [chunk({ content: before })]),
    chunk({
      tool_calls: [{ index: 0, id: tool.id, type: 'function', function: { name: tool.name, arguments: json(tool.input) } }],
    }),
    chunk({}, 'tool_calls'),
  );
};

/** A client that answers with this, and refuses to say more. */
export const clientOf = (run: (model: string, input: object, options: object) => Promise<Response>): LanguageModelClient => ({
  // SAFETY: of all a binding does, the engine asks for `run` alone, and always for the raw response.
  raw: Effect.succeed({ run } as unknown as Effect.Success<LanguageModelClient['raw']>),
});

/** What a call is made through, the requests it made and the rows it wrote. */
export const gemma = (...answers: readonly Response[]) => {
  const asked: { readonly model: string; readonly input: Readonly<Record<string, unknown>>; readonly options: object }[] = [];
  const spent: Spend[] = [];
  const client = clientOf((model, input, options) => {
    asked.push({ input: { ...input }, model, options });
    return Promise.resolve(answers[asked.length - 1] ?? refuses(500, {}));
  });
  const ledger = Layer.succeed(SpendLedger, { record: (spend) => Effect.sync(() => void spent.push(spend)) });
  return { asked, layer: Layer.merge(workersAiLayer(client), ledger), spent };
};
