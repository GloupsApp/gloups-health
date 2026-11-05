import { Effect } from 'effect';
import { z } from 'zod';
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
}

export interface AgentConversation {
  system: string;
  text: string;
  tools: AgentTool[];
  maxTurns: number;
  effort: EffortLevel;
  spend?: Spend;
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
  input: z.ZodRawShape;
  handler: (input: unknown) => Effect.Effect<string, Error>;
}

export function defineAgentTool<Shape extends z.ZodRawShape>(spec: {
  name: string;
  description: string;
  input: Shape;
  handler: (input: z.output<z.ZodObject<Shape>>) => Effect.Effect<string, Error>;
}): AgentTool {
  const schema = z.object(spec.input);
  return {
    ...spec,
    handler: (input) =>
      Effect.suspend(() => {
        const parsed = schema.safeParse(input);
        return parsed.success ? spec.handler(parsed.data) : Effect.fail(parsed.error);
      }),
  };
}

/** What every feature asks of the model. */
export interface Agent {
  available(): boolean;
  run<T>(request: AgentRequest): Effect.Effect<AgentAnswer<T>, AgentError>;
  stream<T, E = never, R = never>(
    request: AgentRequest,
    emit: (delta: string) => Effect.Effect<void, E, R>,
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

/** The model answers with the schema, but sometimes wrapped in a fenced block. */
export function parseAnswer<T>(text: string): T | null {
  const body = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(body) as T;
  } catch {
    return null;
  }
}
