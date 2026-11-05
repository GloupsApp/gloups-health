import { Data, Deferred, Effect, Option, Queue, Redacted, Semaphore } from 'effect';
import { z } from 'zod';
import * as tables from '../db/schema';
import { Logger } from '../logger';
import type { AgentConfig } from '../config';
import type {
  EffortLevel,
  Options,
  SDKAssistantMessageError,
  SDKMessage,
  SDKResultSuccess,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type Anthropic from '@anthropic-ai/sdk';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AiProviderError, AiUnavailableException, translateAiError, type AgentError } from './errors';
import type { Database } from '../db/database';

export interface AgentRequest {
  system: string;
  text: string;
  /** A photo to read, when the question is about one. */
  image?: { base64: string; mediaType: Anthropic.Base64ImageSource['media_type'] };
  schema: Record<string, unknown>;
  /** Set when the caller reads the answer as it is written. */
  streaming?: boolean;
  /** What the model may look up on the way to its answer. */
  tools?: AgentTool[];
  /**
   * How long the model thinks before answering. The house model cannot skip
   * thinking, so this is the only lever on waiting; its default is medium,
   * which is why every caller names one.
   */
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

/**
 * Claude Code, run as a library, for the calls that must reach the big model.
 *
 * The plain Messages API and this both accept the same subscription token, but
 * a subscription stops serving the big models over the raw API past half its
 * weekly quota and keeps serving them here. Rather than dress a raw call up as
 * something it is not, the calls that need the accuracy actually go through
 * Claude Code.
 *
 * It costs around thirteen thousand tokens of its own scaffolding per call,
 * almost all of it read from the prompt cache after the first, and about eight
 * seconds.
 */
type AgentSdk = typeof import('@anthropic-ai/claude-agent-sdk');
/** A tool as its owner describes it, free of anything the SDK imposes. */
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

let sdk: Promise<AgentSdk> | null = null;

/** What a subscription says once its usage limit is reached; another token may still have room. */
const SPENT: SDKAssistantMessageError[] = ['rate_limit', 'billing_error'];
/** How long a spent token is set aside when the refusal gives no reset time. */
const SPENT_MS = 60 * 60 * 1000;

export class AgentDirectoryError extends Data.TaggedError('AgentDirectoryError')<{ readonly cause: unknown }> {}

export class AgentService {
  private readonly logger = new Logger(AgentService.name);

  private readonly limiter: Semaphore.Semaphore;
  /** When each token that hit its usage limit may be tried again. */
  private readonly spentUntil = new Map<string, number>();

  private constructor(
    private readonly config: AgentConfig,
    private readonly cwd: string,
    private readonly db?: Database,
  ) {
    this.limiter = Semaphore.makeUnsafe(config.concurrency);
  }

  static make(config: AgentConfig, db?: Database) {
    return Effect.map(
      Effect.acquireRelease(
        Effect.tryPromise({
          try: () => mkdtemp(join(tmpdir(), 'mioum-agent-')),
          catch: (cause) => new AgentDirectoryError({ cause }),
        }),
        (cwd) =>
          Effect.tryPromise({
            try: () => rm(cwd, { recursive: true, force: true }),
            catch: (cause) => new AgentDirectoryError({ cause }),
          }).pipe(Effect.ignore),
      ),
      (cwd) => new AgentService(config, cwd, db),
    );
  }

  /**
   * What the call cost, kept as it is reported. An app open to everyone has to
   * know the price of a photo before it promises anything.
   */
  private record(spend: Spend | undefined, model: string, result: SDKResultSuccess) {
    if (spend === undefined || this.db === undefined) return Effect.void;
    return this.db
      .insert(tables.aiSpend)
      .values({
        userId: spend.userId,
        purpose: spend.purpose,
        model,
        costUsd: result.total_cost_usd ?? 0,
        inputTokens: result.usage?.input_tokens ?? 0,
        outputTokens: result.usage?.output_tokens ?? 0,
        cachedTokens: result.usage?.cache_read_input_tokens ?? 0,
        durationMs: Math.round(result.duration_ms ?? 0),
      })
      .pipe(Effect.ignore);
  }

  /** Set when a subscription token is configured; the raw path stays for an API key. */
  available(): boolean {
    return this.token() !== '';
  }

  private sdk(): Promise<AgentSdk> {
    sdk ??= import('@anthropic-ai/claude-agent-sdk');
    return sdk;
  }

  private token(): string {
    return Redacted.value(this.config.oauthToken) || Redacted.value(this.config.accessToken);
  }

  /**
   * Runs the query on the first token with quota left. A token refused for its
   * usage limit before a word is written is set aside until its reset, and the
   * same call starts over on the fallback token.
   */
  private query<A, E, R>(
    sdk: AgentSdk,
    prompt: () => string | AsyncIterable<SDKUserMessage>,
    options: Options,
    consume: (message: SDKMessage) => Effect.Effect<A | undefined, E, R>,
    empty: A,
  ) {
    return Effect.gen({ self: this }, function* () {
      const now = Date.now();
      const fallback = Redacted.value(this.config.fallbackToken);
      const tokens = [this.token(), fallback].filter(
        (token) => token !== '' && (this.spentUntil.get(token) ?? 0) <= now,
      );
      // Every token set aside: the main one is tried anyway, a limit can lift early.
      if (tokens.length === 0) tokens.push(this.token());

      for (const [index, token] of tokens.entries()) {
        const attempt = yield* Effect.scoped(
          Effect.gen({ self: this }, function* () {
            const run = yield* Effect.acquireRelease(
              Effect.try({
                try: () =>
                  sdk.query({
                    prompt: prompt(),
                    options: {
                      ...options,
                      cwd: this.cwd,
                      permissionMode: 'dontAsk',
                      // The subprocess receives only these variables.
                      env: {
                        PATH: process.env.PATH,
                        HOME: process.env.HOME,
                        TMPDIR: process.env.TMPDIR,
                        CLAUDE_CODE_OAUTH_TOKEN: token,
                      },
                    },
                  }),
                catch: providerError,
              }),
              (query) => Effect.try({ try: () => query.close(), catch: providerError }).pipe(Effect.ignore),
            );
            let spoken = false;
            let resetsAt: number | undefined;
            while (true) {
              const step = yield* Effect.tryPromise({ try: () => run.next(), catch: providerError });
              if (step.done) return Option.some(empty);
              const message = step.value;
              if (message.type === 'rate_limit_event' && message.rate_limit_info.status === 'rejected') {
                resetsAt = message.rate_limit_info.resetsAt;
              }
              if (
                message.type === 'assistant' &&
                message.error !== undefined &&
                SPENT.includes(message.error)
              ) {
                this.spentUntil.set(token, resetsAt === undefined ? Date.now() + SPENT_MS : resetsAt * 1000);
                yield* this.logger.warn(`token ${index} hit its usage limit (${message.error})`);
                if (!spoken && index < tokens.length - 1) return Option.none<A>();
              }
              if (message.type === 'stream_event') spoken = true;
              const answer = yield* consume(message);
              if (answer !== undefined) return Option.some(answer);
            }
          }),
        );
        if (Option.isSome(attempt)) return attempt.value;
      }
      return empty;
    });
  }

  /**
   * A conversation can use tools and answer in plain words. A null withdraws
   * the words said before a tool call, and a { tool } names the tool.
   */
  converse<E, R>(
    request: AgentConversation,
    emit: (event: AgentConversationEvent) => Effect.Effect<void, E, R>,
  ): Effect.Effect<{ text: string; model: string }, AgentError | E, R> {
    return Effect.scoped(
      Effect.gen({ self: this }, function* () {
        const model = this.config.model;
        const sdk = yield* this.loadSdk();
        const withTool = yield* this.conversationPermit();
        const server = yield* this.toolServer(sdk, request.tools, withTool);
        let spoken = false;

        return yield* this.query(
          sdk,
          () => request.text,
          {
            model,
            effort: request.effort,
            systemPrompt: request.system,
            mcpServers: { mioum: server },
            tools: [],
            allowedTools: request.tools.map((one) => `mcp__mioum__${one.name}`),
            maxTurns: request.maxTurns,
            settingSources: [],
            includePartialMessages: true,
          },
          (message) =>
            Effect.gen({ self: this }, function* () {
              if (message.type === 'stream_event') {
                const event = message.event;
                if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
                  spoken = true;
                  yield* emit(event.delta.text);
                } else if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
                  if (spoken) {
                    spoken = false;
                    yield* emit(null);
                  }
                  yield* emit({ tool: event.content_block.name.replace('mcp__mioum__', '') });
                }
              }
              if (message.type !== 'result') return;
              if (message.subtype !== 'success') {
                yield* this.logger.warn(`coach run ended as ${message.subtype}`);
                return { text: '', model };
              }
              yield* this.record(request.spend, model, message);
              return { text: message.result, model };
            }),
          { text: '', model },
        );
      }),
    );
  }

  /**
   * A coach tool may start another agent query. Hand back the permit while
   * tools run, or concurrent coach turns could deadlock waiting for analysis.
   */
  private conversationPermit() {
    return Effect.gen({ self: this }, function* () {
      const queue = yield* Queue.unbounded<Deferred.Deferred<void>>();
      const acquired = yield* Deferred.make<void>();
      let release = yield* Deferred.make<void>();
      let running = 0;
      yield* Effect.forkScoped(
        Effect.forever(
          Effect.gen({ self: this }, function* () {
            const gate = yield* Queue.take(queue);
            yield* this.limiter.withPermit(
              Deferred.succeed(acquired, undefined).pipe(Effect.andThen(Deferred.await(gate))),
            );
          }),
        ),
      );
      yield* Queue.offer(queue, release);
      yield* Deferred.await(acquired);

      return (effect: Effect.Effect<string, Error>) =>
        Effect.acquireUseRelease(
          Effect.sync(() => {
            if (running++ === 0) Deferred.doneUnsafe(release, Effect.void);
          }),
          () => effect,
          () =>
            Effect.sync(() => {
              if (--running !== 0) return;
              release = Deferred.makeUnsafe<void>();
              Queue.offerUnsafe(queue, release);
            }),
        );
    });
  }

  run<T>(request: AgentRequest): Effect.Effect<AgentAnswer<T>, AgentError> {
    return this.ask<T, never, never>(request, () => Effect.void);
  }

  stream<T, E = never, R = never>(
    request: AgentRequest,
    emit: (delta: string) => Effect.Effect<void, E, R>,
  ): Effect.Effect<AgentAnswer<T>, AgentError | E, R> {
    return this.ask<T, E, R>({ ...request, streaming: true }, emit);
  }

  private ask<T, E, R>(request: AgentRequest, emit: (delta: string) => Effect.Effect<void, E, R>) {
    return Effect.suspend(() =>
      this.limiter.withPermit(
        Effect.scoped(
          Effect.gen({ self: this }, function* () {
            const model = this.config.model;
            const sdk = yield* this.loadSdk();
            const tools = request.tools ?? [];
            const toolOptions =
              tools.length === 0
                ? { allowedTools: [], maxTurns: 1 }
                : {
                    allowedTools: tools.map((one) => `mcp__mioum__${one.name}`),
                    maxTurns: 3,
                    mcpServers: { mioum: yield* this.toolServer(sdk, tools) },
                  };
            const empty: AgentAnswer<T> = { parsed: null, model };

            return yield* this.query(
              sdk,
              () => this.prompt(request),
              {
                model,
                systemPrompt: request.system,
                effort: request.effort,
                settingSources: [],
                outputFormat: { type: 'json_schema', schema: request.schema },
                includePartialMessages: request.streaming === true,
                tools: [],
                ...toolOptions,
              },
              (message) =>
                Effect.gen({ self: this }, function* () {
                  if (message.type === 'stream_event') {
                    const event = message.event;
                    if (event.type === 'content_block_delta') {
                      if (event.delta.type === 'text_delta') yield* emit(event.delta.text);
                      else if (event.delta.type === 'input_json_delta') yield* emit(event.delta.partial_json);
                    }
                  }
                  if (message.type !== 'result') return;
                  if (message.subtype !== 'success') {
                    yield* this.logger.warn(`agent run ended as ${message.subtype}`);
                    return empty;
                  }
                  yield* this.record(request.spend, model, message);
                  return { parsed: parseAnswer<T>(message.result), model };
                }),
              empty,
            );
          }),
        ),
      ),
    );
  }

  private loadSdk() {
    return Effect.tryPromise({ try: () => this.sdk(), catch: providerError });
  }

  private toolServer(
    sdk: AgentSdk,
    tools: AgentTool[],
    withTool: (effect: Effect.Effect<string, Error>) => Effect.Effect<string, Error> = (effect) => effect,
  ) {
    return Effect.gen(function* () {
      const context = yield* Effect.context();
      const controller = yield* Effect.acquireRelease(
        Effect.sync(() => new AbortController()),
        (controller) => Effect.sync(() => controller.abort()),
      );
      const runTool = Effect.runPromiseWith(context);
      return yield* Effect.try({
        try: () =>
          sdk.createSdkMcpServer({
            name: 'mioum',
            tools: tools.map((one) =>
              sdk.tool(one.name, one.description, one.input, async (input) => ({
                content: [
                  {
                    type: 'text',
                    text: await runTool(withTool(Effect.suspend(() => one.handler(input))), {
                      signal: controller.signal,
                    }),
                  },
                ],
              })),
            ),
          }),
        catch: providerError,
      });
    });
  }

  /**
   * A photo has to travel as a content block, which the string form cannot
   * carry, so an image turns the prompt into a one-message stream.
   */
  private prompt(request: AgentRequest): string | AsyncIterable<SDKUserMessage> {
    if (request.image === undefined) return request.text;

    const content: Anthropic.ContentBlockParam[] = [
      {
        type: 'image',
        source: {
          type: 'base64',
          media_type: request.image.mediaType,
          data: request.image.base64,
        },
      },
      { type: 'text', text: request.text },
    ];

    async function* once(): AsyncGenerator<SDKUserMessage> {
      yield {
        type: 'user',
        message: { role: 'user', content },
        parent_tool_use_id: null,
        session_id: '',
      };
    }

    return once();
  }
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

function providerError(cause: unknown): AgentError {
  const mapped = translateAiError(cause);
  return mapped instanceof AiUnavailableException
    ? mapped
    : new AiProviderError({ cause, message: 'Claude SDK call failed' });
}

export type Agent = Pick<AgentService, 'available' | 'run' | 'stream' | 'converse'>;
