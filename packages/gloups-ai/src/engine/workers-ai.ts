import { type LanguageModelClient, makeLanguageModelLayer } from '@alchemy.run/cloudflare/AI/LanguageModel';
import type { AiCode } from '@gloups/domain/Ai/Failure';
import type { SpendPurpose } from '@gloups/domain/Ai/SpendLedger';
import { RuntimeContext } from 'alchemy/RuntimeContext';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Order from 'effect/Order';
import * as Str from 'effect/String';

import { Models } from './models.ts';

/** Reads pictures and calls tools, on the free plan. */
export const GEMMA = '@cf/google/gemma-4-26b-a4b-it';

/** The most each feature may write, in tokens. It only stops a runaway: what is billed is what was written. */
const ROOM: Readonly<Record<SpendPurpose, number>> = {
  macros: 300,
  tips: 1500,
  text: 3000,
  photo: 3000,
  correction: 3000,
  coach: 3000,
  ideas: 6000,
  'batch-swap': 6000,
  batch: 12_000,
  week: 16_000,
};

/** The one the evaluations were scored with. */
const TEMPERATURE = 0.2;

interface Part {
  readonly type: string;
}

interface Message {
  readonly role: string;
  readonly content?: string | readonly Part[] | undefined;
}

interface Input {
  readonly messages: readonly Message[];
}

const picturesFirst = Order.mapInput(Order.Boolean, ({ type }: Part) => type === 'text');

/** The request as Gemma answers best: one system message, pictures ahead of the words about them, no thinking aloud. */
const forGemma = ({ messages, ...input }: Input) => {
  const [system, others] = Arr.span(messages, ({ role }) => role === 'system');
  return {
    ...input,
    messages: [
      { role: 'system', content: Arr.join(Arr.map(system, ({ content }) => (typeof content === 'string' ? content : '')), '') },
      ...Arr.map(others, ({ content, ...message }) => ({
        ...message,
        content: typeof content === 'object' ? Arr.sort(content, picturesFirst) : content,
      })),
    ],
    chat_template_kwargs: { enable_thinking: false },
  };
};

/** Read in place of its code, which is 3036 in the documentation and 4006 in truth. No room left, 3040, has the same status. */
const USED_UP = 'daily free allocation';

const codeOf = (status: number, ...[said]: [said: string]): AiCode => {
  if (status === 429) return Str.includes(said, USED_UP) ? 'ai_used_up' : 'ai_rate_limited';
  if (status === 401 || status === 403) return 'ai_credential_invalid';
  return status === 408 || status >= 500 ? 'ai_overloaded' : 'ai_failed';
};

/** Our code and nothing else, which `failureOf` reads: the provider's own words can quote the prompt. */
const refusal = (code: AiCode) => Promise.reject(new Error(code));

/** All that is asked of the binding. */
interface Runner {
  readonly run: (model: string, input: Input, options: object) => Promise<Response>;
}

/** The same binding, asked as Gemma answers best, and whose refusals are ours. */
const asking = (ai: Runner): Runner => ({
  run: (model, input, options) =>
    ai.run(model, forGemma(input), options).then(
      (response) =>
        response.ok ? response : response.text().then((said) => refusal(codeOf(response.status, said))),
      () => refusal('ai_overloaded'),
    ),
});

/** Gemma, on Cloudflare Workers AI. `raw` is a Worker's binding, or what answers like one. */
export const workersAiLayer = ({ raw }: LanguageModelClient) => {
  // SAFETY: the adapter only calls `run`, with messages and for the raw response, which is what a Runner takes and gives.
  const runner = raw as unknown as Effect.Effect<Runner, never, RuntimeContext>;
  const client = { raw: Effect.map(runner, asking) } as unknown as LanguageModelClient;
  return Layer.succeed(Models, {
    provider: 'cloudflare',
    photos: GEMMA,
    words: GEMMA,
    layer: ({ model, purpose }) =>
      makeLanguageModelLayer({ client, model, parameters: { maxTokens: ROOM[purpose], temperature: TEMPERATURE } }).pipe(
        // Only a type: `raw` finds the Worker's binding by itself.
        Layer.provide(RuntimeContext.phantom),
      ),
  });
};
