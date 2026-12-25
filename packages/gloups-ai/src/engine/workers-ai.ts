import { type LanguageModelClient, makeLanguageModelLayer } from '@alchemy.run/cloudflare/AI/LanguageModel';
import type { AiCode } from '@gloups/domain/Ai/Failure';
import type { SpendPurpose } from '@gloups/domain/Ai/SpendLedger';
import { RuntimeContext } from 'alchemy/RuntimeContext';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';

import { callsRestored } from './leaked-calls.ts';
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

interface ToolCall {
  readonly function: { readonly name: string; readonly arguments: string };
}

interface Message {
  readonly role: string;
  readonly content?: string | readonly Part[] | undefined;
  readonly tool_calls?: readonly ToolCall[];
}

interface Input {
  readonly messages: readonly Message[];
  readonly tools?: readonly { readonly function: { readonly name: string } }[];
}

const picturesFirst = Order.mapInput(Order.Boolean, ({ type }: Part) => type === 'text');

const decodeObject = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));
const isObject = (text: string) => Option.isSome(decodeObject(text));

/** What Gemma called before. An input it cut short is left out: a server that reads it would refuse the whole request. */
const readable = (call: ToolCall) =>
  isObject(call.function.arguments) ? call : { ...call, function: { ...call.function, arguments: '{}' } };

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
        ...(message.tool_calls === undefined ? {} : { tool_calls: Arr.map(message.tool_calls, readable) }),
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
const ours = (code: AiCode) => new Error(code);

/**
 * A line that says the answer broke, in the format of the chat, of the binding
 * or of the API. The adapter skips it, and takes the end that follows for a real
 * one. In what the model writes, these quotes are escaped.
 */
const BROKEN = /"(?:error|internalCode)"\s*:\s*(?!null)[^\s]|"errors"\s*:\s*\[\s*\{/;

/**
 * The same answer, which fails where the provider says it broke, or where the
 * connection did, and where a call written as words is a call.
 */
const mended = (response: Response, ...[{ tools = [] }]: [input: Input]) => {
  const { body } = response;
  if (body === null) return response;
  const lines = Stream.fromReadableStream({ evaluate: () => body, onError: () => ours('ai_overloaded') }).pipe(
    Stream.decodeText(),
    Stream.splitLines,
    Stream.mapArrayEffect((some) =>
      Arr.findFirst(some, (line) => BROKEN.test(line)).pipe(
        Option.match({
          onNone: () => Effect.succeed(some),
          onSome: (line) => Effect.fail(ours(Str.includes(line, USED_UP) ? 'ai_used_up' : 'ai_overloaded')),
        }),
      ),
    ),
    callsRestored(Arr.map(tools, (tool) => tool.function.name)),
    Stream.map((line) => `${line}\n`),
    Stream.encodeText,
  );
  return new Response(Stream.toReadableStream(lines));
};

/** All that is asked of the binding. */
interface Runner {
  readonly run: (model: string, input: Input, options: object) => Promise<Response>;
}

/**
 * The same binding, asked as Gemma answers best, and whose refusals are ours.
 * The adapter cannot say that nobody waits any more: `signal` does.
 */
const asking =
  (signal: AbortSignal) =>
  (ai: Runner): Runner => ({
    run: (model, input, options) =>
      ai.run(model, forGemma(input), { ...options, signal }).then(
        (response) =>
          response.ok
            ? mended(response, input)
            : response.text().then((said) => Promise.reject(ours(codeOf(response.status, said)))),
        () => Promise.reject(ours('ai_overloaded')),
      ),
  });

/** Aborts once the call is over, however it ended. */
const untilOver = Effect.acquireRelease(
  Effect.sync(() => new AbortController()),
  (controller) => Effect.sync(() => controller.abort()),
);

/** Gemma, on Cloudflare Workers AI. `raw` is a Worker's binding, or what answers like one. */
export const workersAiLayer = ({ raw }: LanguageModelClient) => {
  // SAFETY: the adapter only calls `run`, with messages and for the raw response, which is what a Runner takes and gives.
  const runner = raw as unknown as Effect.Effect<Runner, never, RuntimeContext>;
  return Layer.succeed(Models, {
    provider: 'cloudflare',
    photos: GEMMA,
    words: GEMMA,
    layer: ({ model, purpose }) =>
      Effect.map(untilOver, ({ signal }) => {
        const client = { raw: Effect.map(runner, asking(signal)) } as unknown as LanguageModelClient;
        return makeLanguageModelLayer({ client, model, parameters: { maxTokens: ROOM[purpose], temperature: TEMPERATURE } });
      }).pipe(
        Layer.unwrap,
        // Only a type: `raw` finds the Worker's binding by itself.
        Layer.provide(RuntimeContext.phantom),
      ),
  });
};
