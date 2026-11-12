import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { SecureRandom } from 'effect/crypto';
import { AgentStub } from './agent-stub';
import { request } from './http';
import { startTestApi, type TestApi } from './test-api';
import { SYNTHETIC_PASSWORD, emailFor, signInAs } from './sign-in';

const KEPT_ATTRIBUTES = new Set([
  'db.operation.name',
  'db.system.name',
  'dependency.finish_reason',
  'dependency.name',
  'dependency.operation',
  'dependency.outcome',
  'dependency.provider',
  'effect.fiber.interrupted',
  'error.type',
  'gen_ai.usage.input_tokens',
  'gen_ai.usage.output_tokens',
  'gloups.operation',
  'gloups.outcome',
  'http.request.method',
  'http.response.status_code',
  'http.route',
]);
const SECRET = /SYNTHETICSECRET|64\.25|71\.37|eyJ/;
const METRICS_PORT = 39_464;

interface OtlpEvent {
  name: string;
  attributes: { key: string; value: { stringValue?: string } }[];
}

interface OtlpBatch {
  resourceSpans: {
    resource: { attributes: { key: string; value: { stringValue?: string } }[] };
    scopeSpans: {
      spans: {
        name: string;
        traceId: string;
        attributes: { key: string; value: { stringValue?: string } }[];
        events: OtlpEvent[];
      }[];
    }[];
  }[];
}

describe('telemetry', () => {
  const bodies: string[] = [];
  const lines: string[] = [];
  let collector: ReturnType<typeof Bun.serve>;
  let api: TestApi;
  let log: ReturnType<typeof spyOn>;

  const spans = () =>
    bodies.flatMap((body) =>
      (JSON.parse(body) as OtlpBatch).resourceSpans.flatMap((one) => one.scopeSpans.flatMap((scope) => scope.spans)),
    );

  beforeEach(async () => {
    bodies.length = 0;
    lines.length = 0;
    collector = Bun.serve({
      port: 0,
      async fetch(incoming) {
        bodies.push(await incoming.text());
        return new Response('{}');
      },
    });
    log = spyOn(console, 'log').mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    const agent = new AgentStub();
    agent.reply = 'SYNTHETICSECRET reply';
    api = await startTestApi(agent, {
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `http://127.0.0.1:${collector.port}/v1/traces`,
      METRICS_PORT: String(METRICS_PORT),
      RELEASE_REVISION: 'synthetic-release',
    });
  });

  afterEach(async () => {
    await api.close();
    log.mockRestore();
    await collector.stop(true);
  });

  async function exercise() {
    // Addresses are kept in lower case, so the marked password is what proves sign-in leaks nothing.
    const session = await signInAs(api.url, 'synthetic-secret-install', 'SYNTHETICSECRET-password');
    const auth = { authorization: `Bearer ${session.body.accessToken}` };
    await request(api.url)
      .put('/profile')
      .set(auth)
      .send({
        sex: 'female',
        birthYear: 1990,
        heightCm: 170,
        weightKg: 64.25,
        activityLevel: 'light',
        goal: 'lose',
        rateKgPerWeek: 0.5,
      });
    await request(api.url).post('/analysis/text').set(auth).send({ text: 'SYNTHETICSECRET meal' });
    await request(api.url).get('/foods?q=SYNTHETICSECRET').set(auth);
    await request(api.url).post('/health/weight').set(auth).send({ kg: 71.37 });
    await request(api.url).post('/coach/messages').set(auth).send({ text: 'SYNTHETICSECRET question' });
    await request(api.url).get('/nowhere?secret=SYNTHETICSECRET').set(auth);
    await request(api.url).get('/me').set({ authorization: 'Bearer SYNTHETICSECRET' });
    return auth;
  }

  it('exports only what is listed, and no health data', async () => {
    await exercise();
    await api.close();

    expect(spans().length).toBeGreaterThan(5);
    const keys = new Set(spans().flatMap((span) => span.attributes.map(({ key }) => key)));
    expect([...keys].filter((key) => !KEPT_ATTRIBUTES.has(key))).toEqual([]);
    const exceptions = spans().flatMap((span) => span.events);
    expect(exceptions.length).toBeGreaterThan(0);
    for (const { name, attributes } of exceptions) {
      expect(name).toBe('exception');
      expect(new Set(attributes.map(({ value }) => value.stringValue?.split(':')[0])).size).toBe(1);
    }
    expect(bodies.join('\n')).not.toMatch(SECRET);
  });

  it('describes the service in every batch', async () => {
    await signInAs(api.url, 'synthetic-install');
    await api.close();

    const attributes = (JSON.parse(bodies[0] ?? '{}') as OtlpBatch).resourceSpans[0]?.resource.attributes ?? [];
    const value = (key: string) => attributes.find((one) => one.key === key)?.value.stringValue;
    expect(value('service.name')).toBe('gloups-api');
    expect(value('service.version')).toBe('synthetic-release');
    expect(value('deployment.environment.name')).toBe('test');
  });

  it('ignores the trace a client asks for', async () => {
    const chosen = 'a'.repeat(32);
    // Plain fetch: the test client would replace this header with its own.
    const answer = await fetch(`${api.url}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', traceparent: `00-${chosen}-${'b'.repeat(16)}-01` },
      body: JSON.stringify({ email: emailFor(SecureRandom.uuidV4Unsafe()), password: SYNTHETIC_PASSWORD, name: '' }),
    });
    expect(answer.status).toBe(200);
    await api.close();

    expect(spans().length).toBeGreaterThan(0);
    expect(spans().map((span) => span.traceId)).not.toContain(chosen);
  });

  it('logs one line per request, by route, with nothing the collector would drop', async () => {
    await exercise();

    const parsed = lines
      .filter((line) => line.startsWith('{'))
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const completed = parsed.filter((line) => line.event === 'HTTP_COMPLETED');
    expect(completed.map((line) => line.route)).toContain('/foods');
    expect(
      completed.find((line) => String(line.route).startsWith('/api/auth/sign-') && line.status_code === 200),
    ).toMatchObject({
      observability: true,
      service: 'gloups-api',
      environment: 'test',
      release: 'synthetic-release',
      method: 'POST',
    });
    expect(lines.join('\n')).not.toMatch(SECRET);
  });

  it('serves metrics on their own port, labelled by route', async () => {
    await exercise();

    const metrics = await (await fetch(`http://127.0.0.1:${METRICS_PORT}/metrics`)).text();
    expect(metrics).toContain('gloups_api_http_requests_total{');
    expect(metrics).toMatch(/route="\/api\/auth\/sign-(up|in)\/email"/);
    expect(metrics).toContain('gloups_api_http_request_duration_seconds_bucket{');
    expect(metrics).not.toMatch(SECRET);
    await request(api.url).get('/metrics').expect(404);
  });

  it('leaves no span behind for a scrape', async () => {
    await fetch(`http://127.0.0.1:${METRICS_PORT}/metrics`);
    await api.close();

    const requests = spans().filter((span) => span.attributes.some(({ key }) => key === 'http.request.method'));
    expect(requests).toEqual([]);
  });

  it('answers with nothing but metrics on their port, whatever is asked', async () => {
    const response = await fetch(`http://127.0.0.1:${METRICS_PORT}/healthz`);

    expect(response.headers.get('content-type')).toBe('text/plain; version=0.0.4; charset=utf-8');
    expect(await response.text()).toContain('gloups_api_');
  });

  it('reports the running release and what only the process can see', async () => {
    const metrics = await (await fetch(`http://127.0.0.1:${METRICS_PORT}/metrics`)).text();
    const value = (line: RegExp) => Number(metrics.match(line)?.[1]);

    expect(metrics).toContain('gloups_api_build_info{revision="synthetic-release"} 1');
    expect(value(/^gloups_api_process_resident_memory_bytes (\S+)$/m)).toBeGreaterThan(0);
    expect(value(/^gloups_api_nodejs_eventloop_lag_p99_seconds (\S+)$/m)).toBeGreaterThanOrEqual(0);
    expect(value(/^gloups_api_database_pool_connections\{state="max"\} (\S+)$/m)).toBeGreaterThan(0);
    expect(metrics).toContain('gloups_api_database_pool_connections{state="used"}');
  });

  describe('around the real model adapter', () => {
    const seen: Headers[] = [];
    let status = 200;
    let ended = true;
    let provider: ReturnType<typeof Bun.serve>;

    const event = (type: string, data: Record<string, unknown>) =>
      `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
    const usage = { input_tokens: 10, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
    const said = [
      event('message_start', {
        message: {
          id: 'msg_stub',
          type: 'message',
          role: 'assistant',
          model: 'stub',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage,
        },
      }),
      event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
      event('content_block_delta', {
        index: 0,
        delta: { type: 'text_delta', text: '{"title":"SYNTHETICSECRET"}' },
      }),
      event('content_block_stop', { index: 0 }),
    ].join('');
    // The reason an answer ended and what it used both arrive at its close.
    const close = [
      event('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } }),
      event('message_stop', {}),
    ].join('');

    beforeEach(async () => {
      seen.length = 0;
      status = 200;
      ended = true;
      provider = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch(incoming) {
          seen.push(incoming.headers);
          if (status !== 200) {
            return Response.json({ error: { message: 'SYNTHETICSECRET refused' } }, { status });
          }
          return new Response(ended ? `${said}${close}` : said, {
            headers: { 'content-type': 'text/event-stream' },
          });
        },
      });
      await api.close();
      api = await startTestApi(undefined, {
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `http://127.0.0.1:${collector.port}/v1/traces`,
        METRICS_PORT: String(METRICS_PORT),
        ANTHROPIC_API_KEY: 'synthetic-key',
        ANTHROPIC_API_URL: `http://127.0.0.1:${provider.port}`,
      });
    });

    afterEach(async () => {
      await api.close();
      await provider.stop(true);
    });

    async function askTheModel() {
      const session = await signInAs(api.url, 'synthetic-install');
      await request(api.url)
        .post('/analysis/text')
        .set({ authorization: `Bearer ${session.body.accessToken}` })
        .send({ text: 'SYNTHETICSECRET meal' });
      const metrics = await (await fetch(`http://127.0.0.1:${METRICS_PORT}/metrics`)).text();
      await api.close();
      expect(seen.length).toBeGreaterThan(0);
      return metrics;
    }

    const rounds = (metrics: string) => metrics.split('\n').filter((line) => line.startsWith('gloups_api_model_rounds_total{'));

    it('tells the provider nothing about our traces', async () => {
      await askTheModel();

      for (const headers of seen) {
        expect(headers.has('traceparent')).toBe(false);
        expect(headers.has('b3')).toBe(false);
      }
    });

    it('records the call as a dependency, and neither prompt nor answer', async () => {
      await askTheModel();

      const keys = new Set(spans().flatMap((span) => span.attributes.map(({ key }) => key)));
      expect(keys).toContain('dependency.name');
      expect(keys).toContain('dependency.outcome');
      expect([...keys].filter((key) => !KEPT_ATTRIBUTES.has(key))).toEqual([]);
      expect(bodies.join('\n')).not.toMatch(SECRET);
    });

    it('records how the answer ended, on the call it belongs to', async () => {
      await askTheModel();

      const call = spans().find((span) => span.attributes.some(({ key }) => key === 'dependency.finish_reason'));
      const reason = call?.attributes.find(({ key }) => key === 'dependency.finish_reason');
      expect(reason?.value.stringValue).toBe('stop');
      expect(call?.attributes.some(({ key }) => key === 'dependency.name')).toBe(true);
    });

    it('counts a round by how it ended, and nothing of what was said', async () => {
      const metrics = await askTheModel();

      expect(rounds(metrics).some((line) => line.includes('reason="stop"'))).toBe(true);
      expect(rounds(metrics).join('\n')).not.toMatch(SECRET);
    });

    // The counters live as long as the process, so each kind is read as a
    // total: a round adds to its own kind and leaves the other where it was.
    const counted = (metrics: string, usage: 'missing' | 'reported') =>
      rounds(metrics)
        .filter((line) => line.includes(`usage="${usage}"`))
        .reduce((total, line) => total + Number(line.split(' ').at(-1)), 0);

    it('tells a round that reported its usage from one that did not', async () => {
      const before = await (await fetch(`http://127.0.0.1:${METRICS_PORT}/metrics`)).text();
      // The provider gives the usage at the close of an answer: cut short, there is none.
      ended = false;
      const without = await askTheModel();
      expect(counted(without, 'missing')).toBeGreaterThan(counted(before, 'missing'));
      expect(counted(without, 'reported')).toBe(counted(before, 'reported'));

      api = await startTestApi(undefined, {
        METRICS_PORT: String(METRICS_PORT),
        ANTHROPIC_API_KEY: 'synthetic-key',
        ANTHROPIC_API_URL: `http://127.0.0.1:${provider.port}`,
      });
      ended = true;
      const reported = await askTheModel();
      expect(counted(reported, 'reported')).toBeGreaterThan(counted(without, 'reported'));
    });

    it('counts a stream that closed without a reason as none', async () => {
      ended = false;
      const metrics = await askTheModel();

      expect(rounds(metrics).some((line) => line.includes('reason="none"'))).toBe(true);
      const call = spans().find((span) => span.attributes.some(({ key }) => key === 'dependency.finish_reason'));
      const reason = call?.attributes.find(({ key }) => key === 'dependency.finish_reason');
      expect(reason?.value.stringValue).toBe('none');
    });

    it('keeps a provider failure to its kind', async () => {
      status = 500;
      await askTheModel();

      expect(bodies.join('\n')).toContain('"dependency.outcome"');
      expect(bodies.join('\n')).not.toMatch(SECRET);
      expect(lines.join('\n')).not.toMatch(SECRET);
    });
  });

  describe('mobile events', () => {
    const event = {
      name: 'screen',
      operation: 'meal',
      outcome: 'success',
      platform: 'ios',
      release: 'synthetic-release',
      timestamp: '2026-11-06T10:00:00.000Z',
      durationMs: 1250,
    };
    const rows: { search: string; user: string | null; key: string | null; body: string }[] = [];
    let answer = 200;
    let clickhouse: ReturnType<typeof Bun.serve>;

    beforeEach(async () => {
      rows.length = 0;
      answer = 200;
      clickhouse = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        async fetch(incoming) {
          rows.push({
            search: new URL(incoming.url).search,
            user: incoming.headers.get('x-clickhouse-user'),
            key: incoming.headers.get('x-clickhouse-key'),
            body: await incoming.text(),
          });
          return new Response('', { status: answer });
        },
      });
      await api.close();
      api = await startTestApi(new AgentStub(), {
        METRICS_PORT: String(METRICS_PORT),
        CLICKHOUSE_URL: `http://127.0.0.1:${clickhouse.port}`,
        CLICKHOUSE_PASSWORD: 'synthetic-password',
      });
    });

    afterEach(async () => {
      await api.close();
      await clickhouse.stop(true);
    });

    const report = (events: unknown[]) => request(api.url).post('/api/telemetry/mobile').send({ events });
    const metrics = async () => (await fetch(`http://127.0.0.1:${METRICS_PORT}/metrics`)).text();

    it('stores an event as a row, under its own user', async () => {
      const { body } = await report([event]).expect(202);

      expect(body).toEqual({ accepted: 1 });
      expect(rows).toHaveLength(1);
      expect(new URLSearchParams(rows[0]?.search).get('query')).toContain('INSERT INTO telemetry.mobile_events');
      expect(rows[0]).toMatchObject({ user: 'gloups_api', key: 'synthetic-password' });
      expect(JSON.parse(rows[0]?.body ?? '{}')).toEqual({
        timestamp: '2026-11-06 10:00:00',
        name: 'screen',
        operation: 'meal',
        outcome: 'success',
        platform: 'ios',
        release: 'synthetic-release',
        duration_ms: 1250,
        count: 1,
      });
    });

    it('counts events by what the dashboards group on', async () => {
      await report([event]).expect(202);

      const text = await metrics();
      expect(text).toContain('gloups_mobile_events_total{');
      expect(text).toContain('operation="meal"');
      expect(text).toContain('gloups_mobile_duration_seconds_bucket{');
    });

    it('stores nothing beyond the listed fields', async () => {
      await report([{ ...event, weightKg: 71.37, note: 'SYNTHETICSECRET', userId: 'SYNTHETICSECRET' }]).expect(202);

      expect(rows[0]?.body).not.toMatch(SECRET);
      expect(rows[0]?.body).not.toContain('weightKg');
    });

    it('refuses what is not on a list', async () => {
      await report([{ ...event, operation: 'SYNTHETICSECRET' }]).expect(400);
      await report([{ ...event, release: 'SYNTHETICSECRET note with spaces' }]).expect(400);
      await report([{ ...event, durationMs: 400_000 }]).expect(400);
      await report(Array.from({ length: 21 }, () => event)).expect(400);

      expect(rows).toEqual([]);
      expect(await metrics()).not.toMatch(SECRET);
    });

    it('keeps a storage failure from the app, and counts the loss', async () => {
      answer = 500;
      await report([event]).expect(202);

      expect(await metrics()).toContain('gloups_mobile_telemetry_dropped_total{platform="ios"}');
    });
  });

  it('answers health checks untraced, and reports the database', async () => {
    const answer = await request(api.url).get('/healthz').expect(200);
    expect(answer.body).toEqual({ status: 'ok' });
    await api.close();

    expect(spans().filter((span) => span.attributes.some(({ key }) => key === 'http.route'))).toEqual([]);
  });
});
