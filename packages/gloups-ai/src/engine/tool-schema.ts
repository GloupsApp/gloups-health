import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Rec from 'effect/Record';
import * as Schema from 'effect/Schema';
import { Tool, Toolkit } from 'effect/ai';

import { modelSchema } from '../model-schema.ts';

/** Something the model may look up or do on the way to its answer. */
export interface ModelTool {
  readonly name: string;
  readonly description: string;
  /** Its input as the model is told about it, in JSON Schema. */
  readonly parameters: Readonly<Record<string, unknown>>;
  /** Says what came of it, as the model reads it. `callId` names this one call. */
  readonly run: (input: unknown, callId: string) => Effect.Effect<string>;
}

/** Tools are told, unlike answers, that nothing beyond the fields listed is expected. */
function closed(node: unknown): unknown {
  if (Arr.isArray(node)) return Arr.map(node, closed);
  if (typeof node !== 'object' || node === null) return node;
  const entries = Arr.map(Rec.toEntries(node as Record<string, unknown>), ([key, value]) => [key, closed(value)] as const);
  return Rec.fromEntries('properties' in node ? [...entries, ['additionalProperties', false] as const] : entries);
}

/**
 * A tool as its feature describes it. A failure is told to the model, which
 * answers without it.
 */
export function defineTool<Fields extends Schema.Struct.Fields>(tool: {
  readonly name: string;
  readonly description: string;
  readonly input: Schema.Struct<Fields> & { readonly DecodingServices: never };
  readonly run: (
    input: Schema.Struct<Fields>['Type'],
    callId: string,
  ) => Effect.Effect<string, { readonly message: string }>;
}): ModelTool {
  const decode = Schema.decodeUnknownEffect(tool.input);
  return {
    name: tool.name,
    description: tool.description,
    parameters: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      ...(tool.input.pipe(modelSchema, closed) as Record<string, unknown>),
    },
    run: (input, callId) =>
      decode(input).pipe(
        Effect.flatMap((value) => tool.run(value, callId)),
        Effect.catch(({ message }) => Effect.succeed(`Erreur: ${message}`)),
      ),
  };
}

/**
 * The tools with their handlers. Each keeps its schema as written: `Tool.make`
 * writes it another way, and every byte of a request counts for the cache.
 */
export const toolkitOf = (tools: readonly ModelTool[]) => {
  const toolkit = Toolkit.make(
    ...Arr.map(tools, ({ description, name, parameters }) =>
      Tool.dynamic(name, { description, parameters, success: Schema.String }),
    ),
  );
  const handlers = Rec.fromEntries(
    Arr.map(tools, ({ name, run }) => {
      const handler = (input: unknown, { toolCallId }: Toolkit.HandlerContext<Tool.Any>) =>
        toolCallId === undefined ? Effect.die(`${name} was run outside of a call`) : run(input, toolCallId);
      return [name, handler] as const;
    }),
  );
  return Effect.flatMap(toolkit.toHandlers(handlers), (context) => Effect.provideContext(toolkit, context));
};
