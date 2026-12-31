import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Record as Rec, Stream } from 'effect';
import * as Base64 from 'effect/encoding/Base64';

import { rounds } from '../../src/engine/rounds.ts';
import { cases } from '../golden/cases.ts';
import { goldenRequests, languagesOf } from '../golden/golden.ts';
import { limitsOf, readRequests, type Request, saidIn } from '../golden/said.ts';
import { json } from '../provider-stub.ts';
import { answerTo, gemma } from '../workers-ai-stub.ts';
import { sam, scoped } from './engine.ts';

type Message = Request['messages'][number];

/** One message of Claude's request, as the messages of a chat completion. */
const rewritten = (names: Readonly<Record<string, string>>) => ({ content, role }: Message): readonly object[] => {
  const text = Arr.flatMap(content, (block) => (block.type === 'text' ? [block.text] : []));
  if (role === 'assistant') {
    const calls = Arr.flatMap(content, (block) =>
      block.type === 'tool_use'
        ? [{ id: block.id, type: 'function', function: { name: block.name, arguments: json(block.input) } }]
        : [],
    );
    return [{ role, content: Arr.join(text, ''), tool_calls: calls }];
  }
  const results = Arr.flatMap(content, (block) =>
    block.type === 'tool_result'
      ? [{ role: 'tool', name: names[block.tool_use_id], tool_call_id: block.tool_use_id, content: block.content }]
      : [],
  );
  const images = Arr.flatMap(content, (block) =>
    block.type === 'image'
      ? [{ type: 'image_url', image_url: { url: `data:${block.source.media_type};base64,${Base64.encode(block.source.data)}` } }]
      : [],
  );
  const words = Arr.join(text, '\n');
  if (text.length === 0) return results;
  return [...results, { role, content: images.length === 0 ? words : [...images, { type: 'text', text: words }] }];
};

/** Claude's request, as a chat completion with one system message. */
const asCompletion = ({ messages, system, tools }: Request) => {
  const names = Rec.fromEntries(
    Arr.flatMap(messages, ({ content }) =>
      Arr.flatMap(content, (block) => (block.type === 'tool_use' ? [[block.id, block.name] as const] : [])),
    ),
  );
  return {
    messages: [
      { role: 'system', content: Arr.join(Arr.map(system, ({ text }) => text), '') },
      ...Arr.flatMap(messages, rewritten(names)),
    ],
    tools:
      tools === undefined
        ? undefined
        : Arr.map(tools, ({ description, input_schema: parameters, name }) => ({
            type: 'function',
            function: { description, name, parameters },
          })),
  };
};

/*
 * Claude's requests are the ones kept, byte for byte. Gemma has none of its
 * own: that it is told the same words is enough, and one set of files is kept
 * when a prompt changes.
 */
describe('Gemma is told what Claude is', () => {
  for (const golden of cases) {
    for (const language of languagesOf(golden)) {
      const id = `${golden.name}.${language}` as const;
      it(id, () =>
        Effect.gen(function* () {
          const requests = yield* goldenRequests(id);
          const kept = yield* readRequests(requests);
          const said = yield* saidIn(requests);
          const { asked, layer } = gemma(...Arr.map(golden.answers, answerTo));
          yield* rounds({
            ...said,
            ...limitsOf(golden),
            caller: { ...sam, language },
            effort: 'low',
            purpose: golden.purpose,
          }).pipe(Stream.runDrain, Effect.provide(layer));
          expect(Arr.map(asked, ({ input: { messages, tools } }) => ({ messages, tools }))).toEqual(
            Arr.map(kept, asCompletion),
          );
        }).pipe(scoped));
    }
  }
});
