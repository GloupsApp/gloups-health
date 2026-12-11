import { Effect, Schema, String as Str } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';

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

const decodeJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

/** A body that is not the JSON it says it is fails the test, as `JSON.parse` would. */
function readBody(type: string, bytes: Uint8Array, text: string): Effect.Effect<unknown> {
  if (Str.startsWith(type, 'image/')) return Effect.succeed(Buffer.from(bytes));
  if (type !== 'application/json' || text === '') return Effect.succeed({});
  return decodeJson(text).pipe(Effect.orDie);
}

const execute = Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
  const response = yield* HttpClient.execute(request);
  const buffer = yield* response.arrayBuffer;
  const bytes = new Uint8Array(buffer);
  const text = new TextDecoder().decode(bytes);
  const type = Str.trim(Str.split(response.headers['content-type'] ?? '', ';')[0]);
  const body = yield* readBody(type, bytes, text);
  return { status: response.status, headers: response.headers, type, text, body } satisfies TestResponse;
});

/**
 * A request to the running API: a promise to `await`, or an Effect to `yield*`
 * in a test written with `Effect.gen`. Both wait for the same request.
 */
export interface TestRequest extends Promise<TestResponse> {
  set(headers: Readonly<Record<string, string>>): TestRequest;
  set(name: string, value: string): TestRequest;
  send(body: unknown): TestRequest;
  expect(status: number): TestRequest;
  expect(check: Check): TestRequest;
  expect(header: string, value: string): TestRequest;
  /** The response, once every `expect` has passed; a failed check is a defect. */
  readonly effect: Effect.Effect<TestResponse>;
  [Symbol.iterator](): Effect.EffectIterator<Effect.Effect<TestResponse>>;
}

function statusCheck(status: number): Check {
  return (response) => {
    if (response.status !== status) {
      throw new Error(`expected ${status}, got ${response.status}: ${Str.slice(response.text, 0, 300)}`);
    }
  };
}

function headerCheck(name: string, value: string | undefined): Check {
  return (response) => {
    const actual = response.headers[Str.toLowerCase(name)];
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

  const sent = Promise.resolve()
    .then(() => execute(request).pipe(Effect.provide(FetchHttpClient.layer), Effect.scoped, Effect.runPromise))
    .then((response) => {
      for (const check of checks) check(response);
      return response;
    });
  const effect = Effect.promise(() => sent);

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
    effect,
    [Symbol.iterator]() {
      return effect[Symbol.iterator]();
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
