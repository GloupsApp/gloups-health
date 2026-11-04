import { readdirSync } from 'node:fs';
import type { ConfigService } from '@nestjs/config';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { AgentService } from './agent.service';
import type { PrismaService } from '../prisma/prisma.service';

const TOKEN = 'sk-ant-oat-test';

function setup() {
  const seen: Options[] = [];
  const query = jest.fn(({ options }: { options: Options }) => {
    seen.push(options);
    return (async function* () {
      yield { type: 'result', subtype: 'success', result: '{"ok":true}' };
    })();
  });
  const config = {
    get: (key: string, fallback?: string) => (key === 'CLAUDE_CODE_OAUTH_TOKEN' ? TOKEN : fallback),
  } as unknown as ConfigService;
  const agent = new AgentService(config, {} as PrismaService);
  agent.onModuleInit();
  jest.spyOn(agent as unknown as { sdk: () => Promise<unknown> }, 'sdk').mockResolvedValue({
    query,
    createSdkMcpServer: (server: unknown) => server,
    tool: (name: string) => ({ name }),
  });
  return { agent, seen };
}

describe('AgentService', () => {
  const secrets = { DATABASE_URL: 'postgres://secret', JWT_SECRET: 'jwt-secret', ANTHROPIC_API_KEY: 'sk-ant-api' };

  beforeAll(() => Object.assign(process.env, secrets));
  afterAll(() => {
    for (const key of Object.keys(secrets)) delete process.env[key];
  });

  it('offers no built-in tool and hands the subprocess no secret', async () => {
    const { agent, seen } = setup();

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
    expect(readdirSync(options.cwd as string)).toEqual([]);
  });

  it('allows only its own tools when it has some', async () => {
    const { agent, seen } = setup();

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
