import { randomUUID } from 'node:crypto';
import { OpenAiClient, OpenAiLanguageModel } from '@effect/ai-openai-compat';
import { Clock, Effect, Layer, Redacted, Schema, Semaphore, Stream } from 'effect';
import { AiError, Chat, Tool, Toolkit, type Prompt, type Response } from 'effect/ai';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';
import type { OpenCodeConfig } from '../config';
import { Database } from '../db/database';
import * as tables from '../db/schema';
import {
  parseAnswer,
  Agent,
  type AgentConversation,
  type AgentConversationEvent,
  type AgentRequest,
  type AgentTool,
  type EffortLevel,
  type Spend,
  toolParameters,
} from './agent';
import { observeDependency, recordModelRound } from '../observability/operations';
import { translateAiError } from './errors';
import { languageInstruction } from './language-instruction';

/** Room to look things up and answer. */
const MAX_TURNS = 3;
/**
 * Go is a flat subscription, so a call has no bill of its own. These are the
 * list prices per token at off-peak hours, enough to compare what things cost.
 */
const INPUT_USD = 0.15 / 1_000_000;
const OUTPUT_USD = 0.6 / 1_000_000;

interface Tokens {
  input: number;
  output: number;
  cached: number;
}

function toolkitFor(tools: AgentTool[]) {
  const toolkit = Toolkit.make(
    ...tools.map((one) =>
      Tool.dynamic(one.name, {
        description: one.description,
        parameters: toolParameters(one),
        success: Schema.String,
      }),
    ),
  );
  const handlers = Object.fromEntries(
    tools.map((one) => [
      one.name,
      (input: unknown) =>
        // A tool that fails tells the model so, and the model answers without it.
        one.handler(input).pipe(Effect.catch((error) => Effect.succeed(`Erreur: ${error.message}`))),
    ]),
  );
  return { toolkit, layer: toolkit.toLayer(handlers as never) };
}

/**
 * The system prompt as the model reads it. The language goes last, after the
 * prompt and its schema, so the French prefix the provider caches never moves.
 */
function jsonSystem(request: AgentRequest): string {
  const schema = JSON.stringify(request.schema);
  return `${request.system}\n\nRéponds uniquement avec un objet JSON conforme à ce schéma, sans bloc de code:\n${schema}${languageInstruction(request.language)}`;
}

/** A conversation's system prompt, with the same language block at its end. */
function conversationSystem(request: AgentConversation): string {
  return `${request.system}${languageInstruction(request.language)}`;
}

function jsonPrompt(request: AgentRequest): Prompt.RawInput {
  const system = jsonSystem(request);
  const image =
    request.image === undefined
      ? []
      : [
          {
            type: 'file' as const,
            mediaType: request.image.mediaType,
            data: Buffer.from(request.image.base64, 'base64'),
          },
        ];
  return [
    { role: 'system', content: system },
    { role: 'user', content: [...image, { type: 'text', text: request.text }] },
  ];
}

function agentError<E>(cause: E) {
  if (AiError.isAiError(cause)) return translateAiError(cause.reason._tag, cause);
  return cause as Exclude<E, AiError.AiError>;
}

/** The model behind every feature: DeepSeek V4.1 Flash through OpenCode Go. */
export function makeOpenCodeAgent(config: OpenCodeConfig, db?: Database): Agent {
  const apiKey = Redacted.value(config.apiKey);
  const limiter = Semaphore.makeUnsafe(config.concurrency);

  /** Go refuses a call without a session, and routes and caches each conversation by it. */
  const clientFor = (session: string) =>
    OpenAiClient.layer({
      apiKey: config.apiKey,
      apiUrl: config.apiUrl,
      transformClient: HttpClient.mapRequest(
        HttpClientRequest.setHeaders({ 'user-agent': 'gloups-api/1.0', 'x-opencode-session': session }),
      ),
    }).pipe(Layer.provide(FetchHttpClient.layer));

  /**
   * What the call used, kept as it is reported. An app open to everyone has to
   * know the price of a photo before it promises anything.
   */
  const record = (spend: Spend | undefined, tokens: Tokens, durationMs: number) => {
    if (spend === undefined || db === undefined) return Effect.void;
    return db
      .insert(tables.aiSpend)
      .values({
        userId: spend.userId,
        purpose: spend.purpose,
        model: config.model,
        costUsd: tokens.input * INPUT_USD + tokens.output * OUTPUT_USD,
        inputTokens: tokens.input,
        outputTokens: tokens.output,
        cachedTokens: tokens.cached,
        durationMs,
      })
      .pipe(Effect.ignore);
  };

  /** Turns until the model answers without calling a tool, or the turns run out. */
  const talk = <E, R>(input: {
    prompt: Prompt.RawInput;
    tools: AgentTool[];
    maxTurns: number;
    effort: EffortLevel;
    spend: Spend | undefined;
    /** Takes the tools away on the last turn, so an answer has to come. */
    mustAnswer: boolean;
    onTurn: () => void;
    onText: (delta: string) => Effect.Effect<void, E, R>;
    onTool: (name: string) => Effect.Effect<void, E, R>;
  }) => {
    const { toolkit, layer } = toolkitFor(input.tools);
    const model = OpenAiLanguageModel.model(config.model, { reasoning_effort: input.effort });
    // No response_format: one of Go's upstreams refuses it at random, so the
    // shape rests on the prompt and on the caller validating the answer.
    return Effect.gen(function* () {
      const startedAt = yield* Clock.currentTimeMillis;
      const tokens: Tokens = { input: 0, output: 0, cached: 0 };
      const tools = yield* toolkit;
      const session = yield* Chat.fromPrompt(input.prompt);

      let answer = '';
      for (let turn = 1; turn <= input.maxTurns; turn += 1) {
        let text = '';
        let called = false;
        let reason: Response.FinishReason | 'none' = 'none';
        let usage: 'reported' | 'missing' = 'missing';
        input.onTurn();
        yield* session
          .streamText({
            prompt: [],
            toolkit: tools,
            toolChoice: input.mustAnswer && turn === input.maxTurns ? 'none' : 'auto',
          })
          .pipe(
            Stream.runForEach((part) => {
              if (part.type === 'finish') {
                tokens.input += part.usage.inputTokens.total ?? 0;
                tokens.output += part.usage.outputTokens.total ?? 0;
                tokens.cached += part.usage.inputTokens.cacheRead ?? 0;
                reason = part.reason;
                if (part.usage.outputTokens.total !== undefined) usage = 'reported';
                return Effect.void;
              }
              if (part.type === 'tool-call') {
                called = true;
                return input.onTool(part.name);
              }
              if (part.type !== 'text-delta') return Effect.void;
              text += part.delta;
              return input.onText(part.delta);
            }),
          );
        // Why the round ended: a cut-off answer looks finished to everything downstream.
        yield* Effect.annotateCurrentSpan('dependency.finish_reason', reason);
        yield* recordModelRound(input.spend?.purpose ?? 'unknown', reason, usage);
        if (!called) {
          answer = text;
          break;
        }
      }

      const finishedAt = yield* Clock.currentTimeMillis;
      yield* record(input.spend, tokens, finishedAt - startedAt);
      return answer;
    }).pipe(
      Effect.provide(Layer.merge(model, layer).pipe(Layer.provide(clientFor(randomUUID())))),
      // The provider has no use for our trace ids.
      Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      Effect.mapError(agentError),
      observeDependency({
        dependency: 'model',
        operation: input.spend?.purpose ?? 'unknown',
        provider: 'opencode',
      }),
    );
  };

  function ask<T, E, R>(request: AgentRequest, emit: (delta: string) => Effect.Effect<void, E, R>) {
    const attempt = Effect.suspend(() => {
      let turnText = '';
      return talk({
        prompt: jsonPrompt(request),
        tools: request.tools ?? [],
        maxTurns: MAX_TURNS,
        effort: request.effort,
        spend: request.spend,
        mustAnswer: true,
        onTurn: () => {
          turnText = '';
        },
        onText: (delta) => {
          turnText += delta;
          // Only what looks like the answer reaches the caller: a tool call
          // written out as text would corrupt a parser reading the stream.
          const start = turnText.trimStart()[0];
          return start === '{' || start === '`' ? emit(delta) : Effect.void;
        },
        onTool: () => Effect.void,
      }).pipe(Effect.map((text) => parseAnswer<T>(text)));
    });

    // One more try before the caller sees a failure: about one answer in twelve
    // is not usable JSON, and the next one almost always is.
    return limiter.withPermit(
      attempt.pipe(
        Effect.filterOrElse(
          (parsed): parsed is T => parsed !== null,
          () => attempt,
        ),
        Effect.map((parsed) => ({ parsed, model: config.model })),
      ),
    );
  }

  /**
   * Holds no permit: a coach tool can start another question, and a turn
   * waiting on a permit its own tool needs would never finish.
   */
  function converse<E, R>(
    request: AgentConversation,
    emit: (event: AgentConversationEvent) => Effect.Effect<void, E, R>,
  ) {
    let spoken = false;
    return talk({
      prompt: [
        { role: 'system', content: conversationSystem(request) },
        { role: 'user', content: request.text },
      ],
      tools: request.tools,
      maxTurns: request.maxTurns,
      effort: request.effort,
      spend: request.spend,
      mustAnswer: false,
      onTurn: () => undefined,
      onText: (delta) => {
        spoken = true;
        return emit(delta);
      },
      onTool: (name) =>
        Effect.gen(function* () {
          if (spoken) {
            spoken = false;
            yield* emit(null);
          }
          yield* emit({ tool: name });
        }),
    }).pipe(Effect.map((text) => ({ text, model: config.model })));
  }

  return {
    available: () => apiKey !== '',
    run: <T>(request: AgentRequest) => ask<T, never, never>(request, () => Effect.void),
    stream: <T, E = never, R = never>(
      request: AgentRequest,
      emit: (delta: string) => Effect.Effect<void, E, R>,
    ) => ask<T, E, R>({ ...request, streaming: true }, emit),
    converse,
  };
}

/** One agent for the whole server, so its limit on concurrent calls holds. */
export function openCodeAgentLayer(config: OpenCodeConfig) {
  return Layer.effect(
    Agent,
    Effect.map(Effect.service(Database), (db) => makeOpenCodeAgent(config, db)),
  );
}
