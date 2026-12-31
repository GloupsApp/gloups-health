/** What a feature said to the engine, read back from the requests kept for it. */
import { Array as Arr, Effect, Record as Rec, Schema } from 'effect';

import type { ModelTool } from '../../src/engine/tool-schema.ts';
import type { GoldenCase } from './golden.ts';

const Block = Schema.Union([
  Schema.Struct({ type: Schema.Literal('text'), text: Schema.String }),
  Schema.Struct({
    type: Schema.Literal('image'),
    source: Schema.Struct({
      media_type: Schema.Literals(['image/jpeg', 'image/png', 'image/webp']),
      data: Schema.Uint8ArrayFromBase64,
    }),
  }),
  Schema.Struct({
    type: Schema.Literal('tool_use'),
    id: Schema.String,
    name: Schema.String,
    input: Schema.Record(Schema.String, Schema.Unknown),
  }),
  Schema.Struct({ type: Schema.Literal('tool_result'), tool_use_id: Schema.String, content: Schema.String }),
]);

const Request = Schema.fromJsonString(
  Schema.Struct({
    system: Schema.Array(Schema.Struct({ text: Schema.String })),
    messages: Schema.Array(Schema.Struct({ role: Schema.Literals(['assistant', 'user']), content: Schema.Array(Block) })),
    tools: Schema.Struct({
      name: Schema.String,
      description: Schema.String,
      input_schema: Schema.Record(Schema.String, Schema.Unknown),
    }).pipe(Schema.Array, Schema.optionalKey),
  }),
);
export type Request = typeof Request.Type;

export const readRequests = (requests: readonly string[]) =>
  Effect.forEach(requests, (request) => Schema.decodeEffect(Request)(request), { concurrency: 1 });

export const saidIn = Effect.fnUntraced(function* (requests: readonly string[]) {
  const all = yield* readRequests(requests);
  const blocks = Arr.flatMap(all, ({ messages }) => Arr.flatMap(messages, ({ content }) => content));
  const results = Rec.fromEntries(
    Arr.flatMap(blocks, (block) => (block.type === 'tool_result' ? [[block.tool_use_id, block.content] as const] : [])),
  );
  const image = Arr.flatMap(blocks, (block) => (block.type === 'image' ? [block.source] : []))[0];
  return {
    image: image === undefined ? undefined : { data: image.data, mediaType: image.media_type },
    system: all[0]?.system[0]?.text ?? '',
    text: Arr.flatMap(blocks, (block) => (block.type === 'text' ? [block.text] : []))[0] ?? '',
    tools: Arr.map(
      all[0]?.tools ?? [],
      ({ description, input_schema: parameters, name }): ModelTool => ({
        name,
        description,
        parameters,
        run: (_, callId) => Effect.succeed(results[callId] ?? 'no such call'),
      }),
    ),
  };
});

export const limitsOf = ({ call }: GoldenCase) =>
  call === 'coach' ? { max: 6, mustAnswer: false } : { max: 3, mustAnswer: true };
