/** The provider, on the loopback address: it speaks the real one's streaming format, from a script. */
import { Array as Arr, Effect, Result, Schedule, Schema } from 'effect';

import type { GoldenAnswer } from './golden/golden.ts';

const encodeJson = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));
export const json = (value: unknown): string => Result.getOrThrow(encodeJson(value));

/** What it says to one request. */
export type Reply =
  | { readonly status: number; readonly message?: string }
  | {
      /** Sent one after the other, so the reader gets them apart. */
      readonly frames: readonly string[];
      /** Goes silent after them, and leaves the answer open. */
      readonly silent?: boolean;
    };

/** What each round of the stub says it used. The provider counts the cached tokens apart. */
export const USED = { fresh: 10, cacheWrite: 40, cacheRead: 100, output: 5 } as const;

const frame = (type: string, data: object): string => `event: ${type}\ndata: ${json({ type, ...data })}\n\n`;

const OPENING = frame('message_start', {
  message: {
    id: 'msg_stub',
    type: 'message',
    role: 'assistant',
    model: 'stub',
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: {
      input_tokens: USED.fresh,
      cache_creation_input_tokens: USED.cacheWrite,
      cache_read_input_tokens: USED.cacheRead,
      output_tokens: 1,
    },
  },
});

const closing = (reason: 'end_turn' | 'max_tokens' | 'tool_use'): readonly string[] => [
  frame('message_delta', {
    delta: { stop_reason: reason, stop_sequence: null },
    usage: { output_tokens: USED.output },
  }),
  frame('message_stop', {}),
];

const block = (index: number, content: object, deltas: readonly object[]): readonly string[] => [
  frame('content_block_start', { index, content_block: content }),
  ...Arr.map(deltas, (delta) => frame('content_block_delta', { index, delta })),
  frame('content_block_stop', { index }),
];

const words = (parts: readonly string[]): readonly string[] =>
  block(
    0,
    { type: 'text', text: '' },
    Arr.map(parts, (text) => ({ type: 'text_delta', text })),
  );

/** An answer in words. */
export const says = (...parts: string[]): Reply => ({ frames: [OPENING, ...words(parts), ...closing('end_turn')] });

interface Use {
  readonly id: string;
  readonly input: object;
  readonly name: string;
}

/** Tools to call together, after some words when there are any. `cut` is an answer that ran out of room. */
export const callsAll = ({
  before,
  cut: short = false,
  tools,
}: {
  readonly tools: readonly Use[];
  readonly before?: string | undefined;
  readonly cut?: boolean;
}): Reply => ({
  frames: [
    OPENING,
    ...(before === undefined ? [] : words([before])),
    ...Arr.flatMap(tools, ({ id, input, name }, index) =>
      block(before === undefined ? index : index + 1, { type: 'tool_use', id, name, input: {} }, [
        { type: 'input_json_delta', partial_json: json(input) },
      ]),
    ),
    ...closing(short ? 'max_tokens' : 'tool_use'),
  ],
});

/** One tool to call. */
export const calls = (tool: Use, ...[before]: [before?: string | undefined]): Reply => callsAll({ before, tools: [tool] });

/** What the provider said in a golden case. */
export const replyTo = (answer: GoldenAnswer): Reply =>
  'text' in answer ? says(answer.text) : calls(answer.tool, answer.before);

/** An answer that never ends. */
export const stalls = (...parts: string[]): Reply => ({
  frames: [OPENING, ...Arr.dropRight(words(parts), 1)],
  silent: true,
});

/** An answer the provider gives up on midway, once its status was already 200. */
export const breaks = (type: string, ...parts: string[]): Reply => ({
  frames: [
    OPENING,
    ...Arr.dropRight(words(parts), 1),
    frame('error', { error: { type, message: 'synthetic' }, request_id: null }),
  ],
});

/** An answer whose connection closes before it said it was over. */
export const cut = (...parts: string[]): Reply => ({ frames: [OPENING, ...words(parts)] });

const utf8 = new TextEncoder();

const bodyOf = ({ frames, silent }: Extract<Reply, { frames: unknown }>) =>
  new ReadableStream({
    start: (controller) => {
      for (const one of frames) controller.enqueue(utf8.encode(one));
      if (silent !== true) controller.close();
    },
  });

/** Answers each request with the next reply, and refuses to say more. It stops with the scope. */
export const provider = (...replies: Reply[]) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const bodies: string[] = [];
      const headers: Headers[] = [];
      let left = 0;
      const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: (request) =>
          request.text().then((body) => {
            const reply = replies[bodies.length] ?? { status: 500 };
            bodies.push(body);
            headers.push(request.headers);
            request.signal.addEventListener('abort', () => {
              left += 1;
            });
            if ('status' in reply) {
              const error = { type: 'error', error: { type: 'synthetic', message: reply.message ?? 'synthetic' } };
              return Response.json(error, { status: reply.status });
            }
            return new Response(bodyOf(reply), { headers: { 'content-type': 'text/event-stream' } });
          }),
      });
      return {
        bodies,
        headers,
        /** Resolves once a request was dropped by who asked. */
        dropped: Effect.suspend(() => (left > 0 ? Effect.void : Effect.fail('still open' as const))).pipe(
          Effect.retry(Schedule.spaced('5 millis')),
          Effect.timeout('3 seconds'),
        ),
        server,
        url: `http://127.0.0.1:${server.port}`,
      };
    }),
    ({ server }) => Effect.promise(() => server.stop(true)),
  );
