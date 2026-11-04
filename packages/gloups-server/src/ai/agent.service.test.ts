import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { readdirSync } from 'node:fs';
import { ConfigService } from '../config';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { AgentService } from './agent.service';

const TOKEN = 'sk-ant-oat-test';

function setup() {
  const seen: Options[] = [];
  const query = mock(({ options }: { options: Options }) => {
    seen.push(options);
    return (async function* () {
      yield { type: 'result', subtype: 'success', result: '{"ok":true}' };
    })();
  });
  const config = new ConfigService({ CLAUDE_CODE_OAUTH_TOKEN: TOKEN });
  const agent = new AgentService(config);
  agent.initialize();
  spyOn(agent as unknown as { sdk: () => Promise<unknown> }, 'sdk').mockResolvedValue({
    query,
    createSdkMcpServer: (server: unknown) => server,
    tool: (name: string) => ({ name }),
  });
  return { agent, seen };
}

describe('AgentService', () => {
  const secrets = { DATABASE_URL: 'postgres://secret', JWT_SECRET: 'jwt-secret', ANTHROPIC_API_KEY: 'sk-ant-api' };

  const previous = new Map<string, string | undefined>();
  let fixture: ReturnType<typeof setup>;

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
  beforeEach(() => {
    fixture = setup();
  });
  afterEach(() => fixture.agent.close());

  it('offers no built-in tool and hands the subprocess no secret', async () => {
    const { agent, seen } = fixture;

    const answer = await agent.run<{ ok: boolean }>({ system: 's', text: 't', schema: {}, effort: 'low' });

    expect(answer.parsed).toEqual({ ok: true });
    const options = seen[0];
    expect(options.tools).toEqual([]);
    expect(options.allowedTools).toEqual([]);
    expect(options.permissionMode).toBe('dontAsk');
    expect(Object.keys(options.env ?? {}).sort()).toEqual(['CLAUDE_CODE_OAUTH_TOKEN', 'HOME', 'PATH', 'TMPDIR']);
    expect(options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBe(TOKEN);
    expect(JSON.stringify(options.env)).not.toMatch(/secret|sk-ant-api/);
    expect(options.cwd).not.toBe(process.cwd());
    if (options.cwd === undefined) throw new Error('Agent sandbox is missing');
    expect(readdirSync(options.cwd)).toEqual([]);
  });

  it('allows only its own tools when it has some', async () => {
    const { agent, seen } = fixture;

    await agent.run({
      system: 's',
      text: 't',
      schema: {},
      effort: 'low',
      tools: [{ name: 'lookup', description: 'd', input: {}, handler: async () => '' }],
    });

    expect(seen[0].tools).toEqual([]);
    expect(seen[0].allowedTools).toEqual(['mcp__mioum__lookup']);
    expect(seen[0].permissionMode).toBe('dontAsk');
  });
});
