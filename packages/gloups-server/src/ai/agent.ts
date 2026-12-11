import { modelSchema } from '@gloups/contracts';
import { Array as Arr, Context, Effect, Option, Record as Rec, Schema, String as Str } from 'effect';
import { pipe } from 'effect/Function';
import type { Language } from '../shared/domain/language';
import type { AgentError } from './errors';

export type EffortLevel = 'low' | 'medium' | 'high';

export interface AgentRequest {
  system: string;
  text: string;
  /** A photo to read, when the question is about one. */
  image?: { base64: string; mediaType: 'image/jpeg' | 'image/png' | 'image/webp' };
  schema: Record<string, unknown>;
  /** Set when the caller reads the answer as it is written. */
  streaming?: boolean;
  /** What the model may look up on the way to its answer. */
  tools?: AgentTool[];
  /** How long the model thinks before answering. */
  effort: EffortLevel;
  /** Who it is for and what it is for, so the call can be priced afterwards. */
  spend?: Spend;
  /** What the person reads. The prompts are French; another language is asked for at their end. */
  language: Language;
}

export interface AgentConversation {
  system: string;
  text: string;
  tools: AgentTool[];
  maxTurns: number;
  effort: EffortLevel;
  spend?: Spend;
  language: Language;
}

export type AgentConversationEvent = string | null | { tool: string };

export interface Spend {
  userId?: string;
  /** photo, text, coach, ideas, tips, macros, correction, portion. */
  purpose: string;
}

export interface AgentAnswer<T> {
  parsed: T | null;
  model: string;
}

/** A tool as its owner describes it, free of anything the provider imposes. */
export interface AgentTool {
  name: string;
  description: string;
  input: Schema.Struct.Fields;
  handler: (input: unknown) => Effect.Effect<string, Error>;
}

export function defineAgentTool<Fields extends Schema.Struct.Fields>(spec: {
  name: string;
  description: string;
  input: Fields;
  handler: (input: Schema.Struct<Fields>['Type']) => Effect.Effect<string, Error>;
}): AgentTool {
  const decode = Schema.decodeUnknownEffect(Schema.Struct(spec.input) as unknown as Schema.Decoder<unknown>);
  return {
    ...spec,
    handler: (input) => decode(input).pipe(Effect.flatMap((value) => spec.handler(value as never))),
  };
}

/** Tools are told, unlike answers, that nothing beyond the fields listed is expected. */
function closed(node: unknown): unknown {
  if (Arr.isArray(node)) return Arr.map(node, closed);
  if (typeof node !== 'object' || node === null) return node;
  const entries = Arr.map(Rec.toEntries(node as Record<string, unknown>), ([key, value]): [string, unknown] => [
    key,
    closed(value),
  ]);
  return Rec.fromEntries('properties' in node ? [...entries, ['additionalProperties', false] as const] : entries);
}

/** A tool's input as the model is told about it. */
export function toolParameters(tool: AgentTool): Record<string, unknown> {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    ...(Schema.Struct(tool.input).pipe(modelSchema, closed) as Record<string, unknown>),
  };
}

/** What every feature asks of the model. */
export class Agent extends Context.Service<
  Agent,
  {
    available(): boolean;
    run<T>(request: AgentRequest): Effect.Effect<AgentAnswer<T>, AgentError>;
    /** A null tells the reader the answer starts over: the model is asked again. */
    stream<T, E = never, R = never>(
      request: AgentRequest,
      emit: (delta: string | null) => Effect.Effect<void, E, R>,
    ): Effect.Effect<AgentAnswer<T>, AgentError | E, R>;
    /**
     * A conversation can use tools and answer in plain words. A null withdraws
     * the words said before a tool call, and a { tool } names the tool.
     */
    converse<E, R>(
      request: AgentConversation,
      emit: (event: AgentConversationEvent) => Effect.Effect<void, E, R>,
    ): Effect.Effect<{ text: string; model: string }, AgentError | E, R>;
  }
>()('@gloups/server/ai/agent') {}

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

/** The model answers with the schema, but sometimes wrapped in a fenced block. */
export function parseAnswer<T>(text: string): T | null {
  const body = pipe(text, Str.trim, Str.replace(/^```(?:json)?\s*/i, ''), Str.replace(/\s*```$/, ''));
  return decodeJson(body).pipe(Option.getOrNull) as T | null;
}
