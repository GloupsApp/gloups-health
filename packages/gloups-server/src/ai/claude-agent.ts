import { AnthropicClient, AnthropicLanguageModel } from '@effect/ai-anthropic';
import {
  Array as Arr,
  Clock,
  Effect,
  Layer,
  Predicate,
  Record as Rec,
  Redacted,
  Result,
  Schema,
  Semaphore,
  Stream,
  String as Str,
} from 'effect';
import { dual } from 'effect/Function';
import { AiError, Chat, Tool, Toolkit, type Prompt, type Response } from 'effect/ai';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';
import type { ModelConfig } from '../config';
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
 * List prices in dollars per million tokens, for prompts under 100,000 tokens,
 * which every Gloups prompt is. Cached is input read back from the provider's
 * cache. A model missing here is recorded with its tokens and no price.
 */
const PRICES: Record<string, { input: number; cached: number; output: number }> = {
  'claude-haiku-5-5': { input: 0.1, cached: 0.01, output: 0.5 },
  'claude-sonnet-5-5': { input: 2, cached: 0.1, output: 10 },
  'claude-opus-5-5': { input: 4, cached: 0.2, output: 20 },
};
/** What asking for inference in the United States adds to the list price. */
const US_INFERENCE = 1.1;
/**
 * Thinking counts as output, so the ceiling leaves room for it before the
 * answer. The provider's own default is the model's maximum.
 */
const MAX_OUTPUT_TOKENS = 16_000;
/** Said on the last turn, in the language of the prompts. */
const LAST_TURN = "Réponds maintenant avec ce que tu sais, sans appeler d'outil.";

function priceOf(model: string, tokens: Tokens): number {
  const price = PRICES[model];
  if (price === undefined) return 0;
  const dollars =
    (tokens.input - tokens.cached) * price.input + tokens.cached * price.cached + tokens.output * price.output;
  return (dollars / 1_000_000) * US_INFERENCE;
}

interface Tokens {
  input: number;
  output: number;
  cached: number;
}

function toolkitFor(tools: AgentTool[]) {
  const toolkit = Toolkit.make(
    ...Arr.map(tools, (one) =>
      Tool.dynamic(one.name, {
        description: one.description,
        parameters: toolParameters(one),
        success: Schema.String,
      }),
    ),
  );
  const handlers = Rec.fromEntries(
    Arr.map(tools, (one) => [
      one.name,
      (input: unknown) =>
        // A tool that fails tells the model so, and the model answers without it.
        one.handler(input).pipe(Effect.catch((error) => Effect.succeed(`Erreur: ${error.message}`))),
    ] as const),
  );
  return { toolkit, layer: toolkit.toLayer(handlers as never) };
}

/**
 * The system prompt as the model reads it. The French part is the same for
 * everyone, so the provider is asked to cache it, with the tools ahead of it.
 * The language goes after the marker, in a block of its own: one cached prefix
 * then serves both languages.
 */
function systemMessages(prefix: string, language: AgentRequest['language']): Prompt.MessageEncoded[] {
  const instruction = languageInstruction(language);
  return [
    { role: 'system', content: prefix, options: { anthropic: { cacheControl: { type: 'ephemeral' } } } },
    ...(instruction === '' ? [] : [{ role: 'system' as const, content: instruction }]),
  ];
}

const encodeJson = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));

function jsonSystem(request: AgentRequest): string {
  const schema = Result.getOrThrow(encodeJson(request.schema));
  return `${request.system}\n\nRéponds uniquement avec un objet JSON conforme à ce schéma, sans bloc de code:\n${schema}`;
}

function jsonPrompt(request: AgentRequest): Prompt.RawInput {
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
    ...systemMessages(jsonSystem(request), request.language),
    { role: 'user', content: [...image, { type: 'text', text: request.text }] },
  ];
}

function agentError<E>(cause: E) {
  if (AiError.isAiError(cause)) return translateAiError(cause.reason._tag, cause);
  return cause as Exclude<E, AiError.AiError>;
}

/**
 * The models behind every feature, on Anthropic's API: one for words, and one
 * for reading a photo, where the smaller model counts far too much on the plate.
 */
export const makeClaudeAgent: {
  (config: ModelConfig, db?: Database['Service']): Agent['Service'];
  (db?: Database['Service']): (config: ModelConfig) => Agent['Service'];
} = dual(
  (args) => Predicate.hasProperty(args[0], 'apiKey'),
  (config: ModelConfig, db?: Database['Service']): Agent['Service'] => {
    const apiKey = Redacted.value(config.apiKey);
    const limiter = Semaphore.makeUnsafe(config.concurrency);

    const client = AnthropicClient.layer({
      apiKey: config.apiKey,
      apiUrl: config.apiUrl,
      transformClient: HttpClient.mapRequest(HttpClientRequest.setHeader('user-agent', 'gloups-api/1.0')),
    }).pipe(Layer.provide(FetchHttpClient.layer));

    /**
     * What the call used, kept as it is reported. An app open to everyone has to
     * know the price of a photo before it promises anything.
     */
    const record = (spend: Spend | undefined, model: string, tokens: Tokens, durationMs: number) => {
      if (spend === undefined || db === undefined) return Effect.void;
      return db
        .insert(tables.aiSpend)
        .values({
          userId: spend.userId,
          purpose: spend.purpose,
          model,
          costUsd: priceOf(model, tokens),
          inputTokens: tokens.input,
          outputTokens: tokens.output,
          cachedTokens: tokens.cached,
          durationMs,
        })
        .pipe(Effect.ignore);
    };

    /** Turns until the model answers without calling a tool, or the turns run out. */
    const talk = <E, R>(input: {
      model: string;
      prompt: Prompt.RawInput;
      tools: AgentTool[];
      maxTurns: number;
      effort: EffortLevel;
      spend: Spend | undefined;
      /** Asks for the answer on the last turn, so the turns do not end on a tool call. */
      mustAnswer: boolean;
      onTurn: () => void;
      onText: (delta: string) => Effect.Effect<void, E, R>;
      onTool: (name: string) => Effect.Effect<void, E, R>;
    }) => {
      const { toolkit, layer } = toolkitFor(input.tools);
      // The shape rests on the prompt and on the caller validating the answer.
      // Tool inputs have optional fields, which strict schemas do not allow.
      const model = AnthropicLanguageModel.model(input.model, {
        max_tokens: MAX_OUTPUT_TOKENS,
        // The privacy policy says where requests are processed.
        inference_geo: 'us',
        output_config: { effort: input.effort },
        strictJsonSchema: false,
      });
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
          // The tools stay offered: the provider drops them when told to use
          // none, and a history that holds tool calls needs them defined.
          const last = input.mustAnswer && turn > 1 && turn === input.maxTurns;
          yield* session
            .streamText({
              prompt: last ? [{ role: 'user', content: LAST_TURN }] : [],
              toolkit: tools,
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
        yield* record(input.spend, input.model, tokens, finishedAt - startedAt);
        return answer;
      }).pipe(
        Effect.provide(Layer.merge(model, layer).pipe(Layer.provide(client))),
        // The provider has no use for our trace ids.
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        Effect.mapError(agentError),
        observeDependency({
          dependency: 'model',
          operation: input.spend?.purpose ?? 'unknown',
          provider: 'anthropic',
        }),
      );
    };

    function ask<T, E, R>(request: AgentRequest, emit: (delta: string | null) => Effect.Effect<void, E, R>) {
      const model = request.image === undefined ? config.model : config.photoModel;
      const attempt = Effect.suspend(() => {
        let turnText = '';
        return talk({
          model,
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
            const start = Str.trimStart(turnText)[0];
            return start === '{' || start === '`' ? emit(delta) : Effect.void;
          },
          onTool: () => Effect.void,
        }).pipe(Effect.map((text) => parseAnswer<T>(text)));
      });

      // One more try before the caller sees a failure: about one answer in twelve
      // is not usable JSON, and the next one almost always is. The reader is told
      // the answer starts over, so it does not read the second after the first.
      return limiter.withPermit(
        attempt.pipe(
          Effect.filterOrElse(
            (parsed): parsed is T => parsed !== null,
            () => Effect.andThen(emit(null), attempt),
          ),
          Effect.map((parsed) => ({ parsed, model })),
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
        model: config.model,
        prompt: [
          ...systemMessages(request.system, request.language),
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
        emit: (delta: string | null) => Effect.Effect<void, E, R>,
      ) => ask<T, E, R>({ ...request, streaming: true }, emit),
      converse,
    };
  },
);

/** One agent for the whole server, so its limit on concurrent calls holds. */
export function claudeAgentLayer(config: ModelConfig) {
  return Effect.service(Database).pipe(
    Effect.map((db) => makeClaudeAgent(config, db)),
    Layer.effect(Agent),
  );
}
