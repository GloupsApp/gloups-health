import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  EffortLevel,
  Options,
  SDKAssistantMessageError,
  SDKMessage,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type Anthropic from '@anthropic-ai/sdk';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { z } from 'zod';
import { ConcurrencyLimiter } from './concurrency';
import { PrismaService } from '../prisma/prisma.service';

export interface AgentRequest {
  system: string;
  text: string;
  /** A photo to read, when the question is about one. */
  image?: { base64: string; mediaType: string };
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
  /** A zod shape; the handler receives whatever it describes. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  input: Record<string, any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  handler: (input: any) => Promise<string>;
}

/**
 * The SDK ships as ESM only and this service is built to CommonJS, so a plain
 * dynamic import would be downlevelled to require and fail. Going through
 * Function keeps a real import in the output.
 */
const importEsm = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<unknown>;

let sdk: Promise<AgentSdk> | null = null;

/** What a subscription says once its usage limit is reached; another token may still have room. */
const SPENT: SDKAssistantMessageError[] = ['rate_limit', 'billing_error'];
/** How long a spent token is set aside when the refusal gives no reset time. */
const SPENT_MS = 60 * 60 * 1000;

@Injectable()
export class AgentService implements OnModuleInit {
  private readonly logger = new Logger(AgentService.name);

  private limiter!: ConcurrencyLimiter;
  /** An empty folder to run in, so the subprocess never starts beside the .env. */
  private cwd!: string;
  /** When each token that hit its usage limit may be tried again. */
  private readonly spentUntil = new Map<string, number>();

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * What the call cost, kept as it is reported. An app open to everyone has to
   * know the price of a photo before it promises anything.
   */
  private async record(spend: Spend | undefined, model: string, message: unknown): Promise<void> {
    if (spend === undefined) return;

    const result = message as {
      total_cost_usd?: number;
      duration_ms?: number;
      usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number };
    };

    try {
      await this.prisma.aiSpend.create({
        data: {
          userId: spend.userId,
          purpose: spend.purpose,
          model,
          costUsd: result.total_cost_usd ?? 0,
          inputTokens: result.usage?.input_tokens ?? 0,
          outputTokens: result.usage?.output_tokens ?? 0,
          cachedTokens: result.usage?.cache_read_input_tokens ?? 0,
          durationMs: Math.round(result.duration_ms ?? 0),
        },
      });
    } catch {
      // Accounting must never be what breaks an answer.
    }
  }

  onModuleInit(): void {
    // Each call is a process of its own, so the ceiling matters more here than
    // it did against a plain HTTP client.
    this.limiter = new ConcurrencyLimiter(
      Number(this.config.get<string>('MIOUM_AI_CONCURRENCY', '4')),
    );
    this.cwd = mkdtempSync(join(tmpdir(), 'mioum-agent-'));
  }

  /** Set when a subscription token is configured; the raw path stays for an API key. */
  available(): boolean {
    return this.token() !== '';
  }

  private sdk(): Promise<AgentSdk> {
    sdk ??= importEsm('@anthropic-ai/claude-agent-sdk') as Promise<AgentSdk>;
    return sdk;
  }

  private token(): string {
    return (
      this.config.get<string>('CLAUDE_CODE_OAUTH_TOKEN', '') ||
      this.config.get<string>('ANTHROPIC_ACCESS_TOKEN', '')
    );
  }

  /**
   * Runs the query on the first token with quota left. A token refused for its
   * usage limit before a word is written is set aside until its reset, and the
   * same call starts over on the fallback token.
   */
  private async *query(
    prompt: () => string | AsyncIterable<SDKUserMessage>,
    options: Options,
  ): AsyncGenerator<SDKMessage> {
    const { query } = await this.sdk();
    const now = Date.now();
    const fallback = this.config.get<string>('CLAUDE_CODE_OAUTH_TOKEN_FALLBACK', '');
    const tokens = [this.token(), fallback].filter(
      (token) => token !== '' && (this.spentUntil.get(token) ?? 0) <= now,
    );
    // Every token set aside: the main one is tried anyway, a limit can lift early.
    if (tokens.length === 0) tokens.push(this.token());

    for (const [index, token] of tokens.entries()) {
      const run = query({
        prompt: prompt(),
        options: {
          ...options,
          cwd: this.cwd,
          // Anything not allowed by name is refused rather than asked about.
          permissionMode: 'dontAsk',
          // The env replaces the subprocess's own: no database URL, JWT secret
          // or API key from this process ever reaches it.
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            TMPDIR: process.env.TMPDIR,
            CLAUDE_CODE_OAUTH_TOKEN: token,
          },
        },
      });
      let spoken = false;
      let resetsAt: number | undefined;
      let refused = false;

      for await (const message of run) {
        if (message.type === 'rate_limit_event' && message.rate_limit_info.status === 'rejected') {
          resetsAt = message.rate_limit_info.resetsAt;
        }
        if (message.type === 'assistant' && message.error !== undefined && SPENT.includes(message.error)) {
          // The reset time comes in seconds, like the API's own headers.
          this.spentUntil.set(token, resetsAt === undefined ? Date.now() + SPENT_MS : resetsAt * 1000);
          this.logger.warn(`token ${index} hit its usage limit (${message.error})`);
          refused = !spoken && index < tokens.length - 1;
          if (refused) break;
        }
        if (message.type === 'stream_event') spoken = true;
        yield message;
      }
      if (!refused) return;
    }
  }

  /**
   * A conversation rather than one question: the model may call the tools it
   * is given and answer in plain words. The loop belongs to the SDK now, so
   * the tool results never travel back through here by hand. A null in the
   * stream means the words written so far were said on the way to a tool and
   * are not part of the answer; a { tool } names the tool the model just reached for.
   */
  async *converse(request: {
    system: string;
    text: string;
    tools: AgentTool[];
    maxTurns: number;
    effort: EffortLevel;
    spend?: Spend;
  }): AsyncGenerator<string | null | { tool: string }, { text: string; model: string }> {
    const model = this.config.get<string>('MIOUM_AI_MODEL', 'claude-opus-5-5');
    // The slot is handed back while a tool runs: a tool that asks the model in
    // turn needs a slot of its own, and holding both would let a few
    // simultaneous turns take every slot and wait on each other forever.
    let slot = this.limiter.acquire();
    let running = 0;
    await slot;

    try {
      const { createSdkMcpServer, tool } = await this.sdk();

      // Callers describe their tools as plain data; only this file knows what
      // the SDK wants them to look like.
      const server = createSdkMcpServer({
        name: 'mioum',
        tools: request.tools.map((one) =>
          tool(one.name, one.description, one.input, async (input) => {
            if (running++ === 0) (await slot)();
            try {
              return { content: [{ type: 'text' as const, text: await one.handler(input) }] };
            } finally {
              if (--running === 0) slot = this.limiter.acquire();
            }
          }),
        ),
      });
      const run = this.query(() => request.text, {
        model,
        effort: request.effort,
        systemPrompt: request.system,
        mcpServers: { mioum: server },
        // No built-in tool: they would cost thousands of tokens of definitions
        // per call and give the model ways to wander off.
        tools: [],
        allowedTools: request.tools.map((one) => `mcp__mioum__${one.name}`),
        maxTurns: request.maxTurns,
        settingSources: [],
        includePartialMessages: true,
      });

      let spoken = false;
      for await (const message of run) {
        if (message.type === 'stream_event') {
          const event = message.event;
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            spoken = true;
            yield event.delta.text;
          } else if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
            if (spoken) {
              spoken = false;
              yield null;
            }
            yield { tool: event.content_block.name.replace('mcp__mioum__', '') };
          }
          continue;
        }

        if (message.type !== 'result') continue;
        if (message.subtype !== 'success') {
          this.logger.warn(`coach run ended as ${message.subtype}`);
          return { text: '', model };
        }
        await this.record(request.spend, model, message);
        return { text: 'result' in message ? String(message.result) : '', model };
      }

      return { text: '', model };
    } finally {
      (await slot)();
    }
  }

  async run<T>(request: AgentRequest): Promise<AgentAnswer<T>> {
    return this.limiter.run(async () => {
      const run = this.ask<T>(request);
      let step = await run.next();
      while (step.done !== true) step = await run.next();
      return step.value;
    });
  }

  /**
   * The same call, read as it is written. The caller holds the slot for as
   * long as it reads, which is why the limiter is taken here rather than
   * around a promise.
   */
  async *stream<T>(request: AgentRequest): AsyncGenerator<string, AgentAnswer<T>> {
    const release = await this.limiter.acquire();
    try {
      return yield* this.ask<T>({ ...request, streaming: true });
    } finally {
      release();
    }
  }

  private async *ask<T>(request: AgentRequest): AsyncGenerator<string, AgentAnswer<T>> {
    const model = this.config.get<string>('MIOUM_AI_MODEL', 'claude-opus-5-5');

    const { createSdkMcpServer, tool } = await this.sdk();
    const tools = request.tools ?? [];

    const options: Options = {
      model,
      systemPrompt: request.system,
      effort: request.effort,
      settingSources: [],
      outputFormat: { type: 'json_schema', schema: request.schema },
      includePartialMessages: request.streaming === true,
      // One question, one answer, unless there is something to look up on the
      // way: then one round of lookups, and the answer.
      // No built-in tool, ever: the model reads a photo, not this server.
      tools: [],
      ...(tools.length === 0
        ? { allowedTools: [], maxTurns: 1 }
        : {
            allowedTools: tools.map((one) => `mcp__mioum__${one.name}`),
            maxTurns: 3,
            mcpServers: {
              mioum: createSdkMcpServer({
                name: 'mioum',
                tools: tools.map((one) =>
                  tool(one.name, one.description, one.input, async (input) => ({
                    content: [{ type: 'text' as const, text: await one.handler(input) }],
                  })),
                ),
              }),
            },
          }),
    };

    const run = this.query(() => this.prompt(request), options);

    for await (const message of run) {
      if (message.type === 'stream_event') {
        const event = message.event;
        if (event.type === 'content_block_delta') {
          // A schema-bound answer never comes as text: the SDK collects it
          // through a tool call of its own, whose input arrives one fragment
          // at a time. Tools the model calls on the way stream the same way,
          // which is harmless here since readers wait for their own key.
          if (event.delta.type === 'text_delta') yield event.delta.text;
          else if (event.delta.type === 'input_json_delta') yield event.delta.partial_json;
        }
        continue;
      }

      if (message.type !== 'result') continue;

      if (message.subtype !== 'success') {
        this.logger.warn(`agent run ended as ${message.subtype}`);
        return { parsed: null, model };
      }

      await this.record(request.spend, model, message);
      const text = 'result' in message ? String(message.result) : '';
      return { parsed: parse<T>(text), model };
    }

    return { parsed: null, model };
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
          media_type: request.image.mediaType as 'image/jpeg',
          data: request.image.base64,
        },
      },
      { type: 'text', text: request.text },
    ];

    async function* once() {
      yield {
        type: 'user' as const,
        message: { role: 'user' as const, content },
        parent_tool_use_id: null,
        session_id: '',
      };
    }

    return once() as unknown as AsyncIterable<SDKUserMessage>;
  }
}

/** The model answers with the schema, but sometimes wrapped in a fenced block. */
function parse<T>(text: string): T | null {
  const body = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(body) as T;
  } catch {
    return null;
  }
}
