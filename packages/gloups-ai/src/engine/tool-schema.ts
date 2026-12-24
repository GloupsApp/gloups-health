import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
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
 * The tools as the model is told of them. Each keeps its schema as written:
 * `Tool.make` writes it another way, and every byte of a request counts for the
 * cache.
 */
export const toolkitOf = (tools: readonly ModelTool[]) =>
  Toolkit.make(
    ...Arr.map(tools, ({ description, name, parameters }) =>
      Tool.dynamic(name, { description, parameters, success: Schema.String }),
    ),
  );

/** A tool as the model called it, by a name it may have made up and with an input nobody has read yet. */
export interface Called {
  readonly id: string;
  readonly name: string;
  readonly params: unknown;
}

/** What came of a call, as the model is told. */
export const resultOf = ({ id, name }: Called, ...[result]: [result: string]) =>
  ({ type: 'tool-result', id, name, isFailure: false, result }) as const;

/** Runs what the model called. A name it made up is answered as a mistake, and the model goes on from there. */
export const toolRunner = (tools: readonly ModelTool[]) => {
  const names = Arr.join(Arr.map(tools, ({ name }) => name), ', ');
  return (called: Called) =>
    Arr.findFirst(tools, ({ name }) => name === called.name).pipe(
      Option.match({
        onNone: () => Effect.succeed(`Erreur: aucun outil ne s'appelle ainsi. Outils: ${names}`),
        onSome: ({ run }) => run(called.params, called.id),
      }),
      Effect.map((result) => resultOf(called, result)),
    );
};
