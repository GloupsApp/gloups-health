import { Effect } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';

/** Held from the start: some scenarios replace the global to stand in for Open Food Facts. */
const realFetch = globalThis.fetch;

export interface TestResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  /** The content type without its parameters. */
  readonly type: string;
  readonly text: string;
  /** JSON when the answer is JSON, the bytes when it is a file, otherwise empty. */
  readonly body: any;
}

type Check = (response: TestResponse) => void;

function readBody(type: string, bytes: Uint8Array, text: string): unknown {
  if (type.startsWith('image/')) return Buffer.from(bytes);
  if (type !== 'application/json' || text === '') return {};
  return JSON.parse(text);
}

const execute = Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
  const response = yield* HttpClient.execute(request);
  const bytes = new Uint8Array(yield* response.arrayBuffer);
  const text = new TextDecoder().decode(bytes);
  const type = (response.headers['content-type'] ?? '').split(';')[0].trim();
  return {
    status: response.status,
    headers: response.headers,
    type,
    text,
    body: readBody(type, bytes, text),
  } satisfies TestResponse;
});

interface TestRequest extends Promise<TestResponse> {
  set(headers: Readonly<Record<string, string>>): TestRequest;
  set(name: string, value: string): TestRequest;
  send(body: unknown): TestRequest;
  expect(status: number): TestRequest;
  expect(check: Check): TestRequest;
  expect(header: string, value: string): TestRequest;
}

function statusCheck(status: number): Check {
  return (response) => {
    if (response.status !== status) {
      throw new Error(`expected ${status}, got ${response.status}: ${response.text.slice(0, 300)}`);
    }
  };
}

function headerCheck(name: string, value: string | undefined): Check {
  return (response) => {
    const actual = response.headers[name.toLowerCase()];
    if (actual !== value) throw new Error(`expected ${name} to be ${value}, got ${actual}`);
  };
}

/**
 * A request to the running API. The calls chained on it run first, since the
 * promise only starts on the next tick, and whatever it `expect`s is checked then.
 */
function testRequest(start: HttpClientRequest.HttpClientRequest): TestRequest {
  let request = start;
  const checks: Check[] = [];

  const sent = Promise.resolve().then(async () => {
    const response = await Effect.runPromise(
      execute(request).pipe(
        Effect.provide(FetchHttpClient.layer),
        Effect.provideService(FetchHttpClient.Fetch, realFetch),
        Effect.scoped,
      ),
    );
    for (const check of checks) check(response);
    return response;
  });

  const chain: TestRequest = Object.assign(sent, {
    set(first: string | Readonly<Record<string, string>>, value?: string) {
      request =
        typeof first === 'string'
          ? HttpClientRequest.setHeader(request, first, value ?? '')
          : HttpClientRequest.setHeaders(request, first);
      return chain;
    },
    send(body: unknown) {
      request = HttpClientRequest.bodyJsonUnsafe(request, body);
      return chain;
    },
    expect(first: number | string | Check, value?: string) {
      if (typeof first === 'function') checks.push(first);
      else checks.push(typeof first === 'number' ? statusCheck(first) : headerCheck(first, value));
      return chain;
    },
  });
  return chain;
}

export function request(base: string) {
  return {
    get: (path: string) => testRequest(HttpClientRequest.get(`${base}${path}`)),
    post: (path: string) => testRequest(HttpClientRequest.post(`${base}${path}`)),
    put: (path: string) => testRequest(HttpClientRequest.put(`${base}${path}`)),
    patch: (path: string) => testRequest(HttpClientRequest.patch(`${base}${path}`)),
    delete: (path: string) => testRequest(HttpClientRequest.delete(`${base}${path}`)),
  };
}
