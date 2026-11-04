import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { readdirSync } from 'node:fs';
import { Effect, Exit, Redacted, Scope } from 'effect';
import type { AgentConfig } from '../config';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { AgentService, defineAgentTool } from './agent.service';

const TOKEN = 'sk-ant-oat-test';

const config: AgentConfig = {
  model: 'claude-opus-5-5',
  concurrency: 1,
  oauthToken: Redacted.make(TOKEN),
  accessToken: Redacted.make(''),
  fallbackToken: Redacted.make(''),
};
const request = { system: 's', text: 't', schema: {}, effort: 'low' } as const;

type QueryStep = IteratorResult<{ type: 'result'; subtype: 'success'; result: string }, void>;

function result(text = '{"ok":true}'): QueryStep {
  return { done: false, value: { type: 'result', subtype: 'success', result: text } };
}

async function setup() {
  const seen: Options[] = [];
  const handlers = new Map<string, (input: unknown) => Promise<unknown>>();
  const close = mock(() => {});
  const query = mock(
    ({ options }: { options: Options }): { next: () => Promise<QueryStep>; close: () => void } => {
      seen.push(options);
      return { next: async () => result(), close };
    },
  );
  const scope = Scope.makeUnsafe();
  const agent = await Effect.runPromise(Scope.provide(AgentService.make(config), scope));
  spyOn(agent as unknown as { sdk: () => Promise<unknown> }, 'sdk').mockResolvedValue({
    query,
    createSdkMcpServer: (server: unknown) => server,
    tool: (
      name: string,
      _description: string,
      _input: unknown,
      handler: (input: unknown) => Promise<unknown>,
    ) => {
      handlers.set(name, handler);
      return { name };
    },
  });
  return { agent, seen, handlers, query, close, scope };
}

describe('AgentService', () => {
  const secrets = {
    DATABASE_URL: 'postgres://secret',
    JWT_SECRET: 'jwt-secret',
    ANTHROPIC_API_KEY: 'sk-ant-api',
  };

  const previous = new Map<string, string | undefined>();
  let fixture: Awaited<ReturnType<typeof setup>>;

  beforeAll(() => {
    for (const [key, value] of Object.entries(secrets)) {
      previous.set(key, process.env[key]);
      process.env[key] = value;
    }
  });
  afterAll(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  beforeEach(async () => {
    fixture = await setup();
  });
  afterEach(() => Effect.runPromise(Scope.close(fixture.scope, Exit.void)));

  it('offers no built-in tool and hands the subprocess no secret', async () => {
    const { agent, seen } = fixture;

    const run = agent.run<{ ok: boolean }>(request);
    expect(seen).toHaveLength(0);
    const answer = await Effect.runPromise(run);

    expect(answer.parsed).toEqual({ ok: true });
    const options = seen[0];
    expect(options.tools).toEqual([]);
    expect(options.allowedTools).toEqual([]);
    expect(options.permissionMode).toBe('dontAsk');
    expect(Object.keys(options.env ?? {}).sort()).toEqual([
      'CLAUDE_CODE_OAUTH_TOKEN',
      'HOME',
      'PATH',
      'TMPDIR',
    ]);
    expect(options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBe(TOKEN);
    expect(JSON.stringify(options.env)).not.toMatch(/secret|sk-ant-api/);
    expect(options.cwd).not.toBe(process.cwd());
    if (options.cwd === undefined) throw new Error('Agent sandbox is missing');
    expect(readdirSync(options.cwd)).toEqual([]);
  });

  it('allows only its own tools when it has some', async () => {
    const { agent, seen } = fixture;

    await Effect.runPromise(
      agent.run({
        ...request,
        tools: [
          defineAgentTool({ name: 'lookup', description: 'd', input: {}, handler: () => Effect.succeed('') }),
        ],
      }),
    );

    expect(seen[0].tools).toEqual([]);
    expect(seen[0].allowedTools).toEqual(['mcp__mioum__lookup']);
    expect(seen[0].permissionMode).toBe('dontAsk');
  });

  it('closes an interrupted SDK query and releases its permit', async () => {
    const { agent, query, close } = fixture;
    const started = Promise.withResolvers<void>();
    query.mockImplementationOnce(() => ({
      next: () => {
        started.resolve();
        return new Promise<QueryStep>(() => {});
      },
      close,
    }));
    const controller = new AbortController();
    const waiting = Effect.runPromiseExit(
      agent.stream(request, () => Effect.void),
      { signal: controller.signal },
    );
    await started.promise;
    controller.abort();
    expect(Exit.isFailure(await waiting)).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);

    const next = await Effect.runPromise(agent.run(request));
    expect(next.parsed).toEqual({ ok: true });
  });

  it('lets a coach tool run another query when there is only one permit', async () => {
    const { agent, handlers, query, close } = fixture;
    query.mockImplementationOnce(() => ({
      next: async () => {
        const handler = handlers.get('nested');
        if (handler === undefined) throw new Error('Missing tool handler');
        const output = await handler({});
        expect(output).toEqual({ content: [{ type: 'text', text: 'nested answered' }] });
        return result('done');
      },
      close,
    }));

    const answer = await Effect.runPromise(
      agent.converse(
        {
          system: 's',
          text: 't',
          effort: 'low',
          maxTurns: 2,
          tools: [
            defineAgentTool({
              name: 'nested',
              description: 'Runs a nested query',
              input: {},
              handler: () => agent.run(request).pipe(Effect.as('nested answered')),
            }),
          ],
        },
        () => Effect.void,
      ),
    );

    expect(answer.text).toBe('done');
    expect(query).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledTimes(2);
  });
});
