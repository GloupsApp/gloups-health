import { BASE_URL } from "@/api/client";
import { writeSession } from "@/api/session";
import type { SseMessage } from "@/api/sse";

/**
 * Stands in for the server under the real client: every request goes through
 * `fetch` or `XMLHttpRequest` as it would on a phone, and a test answers it.
 * An answer is a body, or an error named the way the client names failures:
 * `api_error_<status>` for a status, anything else for a network that answered
 * nothing.
 */

/** Answers one request by its path, as `apiFetch` would have returned it. */
export type ApiHandler = jest.Mock<Promise<unknown>, [string, RequestInit]>;

export interface StreamCall {
  url: string;
  /** The JSON text sent, as the server reads it. */
  body: string;
  headers: Record<string, string>;
  /** Sends one event down the stream, at once. */
  emit: (message: SseMessage) => void;
}

/** Answers one stream: it emits its events, then settles when the stream ends. */
export type StreamHandler = jest.Mock<Promise<void>, [StreamCall]>;

export interface FakeServer {
  api: ApiHandler;
  stream: StreamHandler;
}

/** Resolves once every promise already settled has run its callbacks. */
export const settled = (): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setImmediate(() => resolve(undefined));

  return promise;
};

const statusOf = (cause: unknown): number | null => {
  const match = /^api_error_(?<status>\d+)$/u.exec(
    cause instanceof Error ? cause.message : ""
  );

  return match?.groups?.status === undefined
    ? null
    : Number(match.groups.status);
};

const respond = async (
  api: ApiHandler,
  url: string,
  init: RequestInit
): Promise<Response> => {
  try {
    const body = await api(url.slice(BASE_URL.length), init);

    return body === undefined
      ? new Response(null, { status: 204 })
      : Response.json(body);
  } catch (error) {
    const status = statusOf(error);

    // fetch only throws when the request never reached anyone.
    if (status === null) {
      throw error;
    }

    return new Response("", { status });
  }
};

type Listener = () => void;

/** The part of XMLHttpRequest a stream reads, answered by the test. */
const streamRequestClass = (stream: StreamHandler) =>
  class FakeStreamRequest {
    responseText = "";

    status = 0;

    private url = "";

    private readonly headers: Record<string, string> = {};

    private readonly listeners = new Map<string, Listener[]>();

    private ended = false;

    open(_method: string, url: string): void {
      this.url = url;
    }

    setRequestHeader(name: string, value: string): void {
      this.headers[name] = value;
    }

    addEventListener(type: string, listener: Listener): void {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }

    abort(): void {
      this.end("abort");
    }

    send(body: string): void {
      const emit = (message: SseMessage) => {
        if (this.ended) {
          return;
        }

        const data = message.data
          .split("\n")
          .map((line) => `data: ${line}`)
          .join("\n");

        this.responseText += `event: ${message.event}\n${data}\n\n`;
        this.fire("progress");
      };

      void this.answer({
        body,
        emit,
        headers: this.headers,
        url: this.url,
      });
    }

    private async answer(call: StreamCall): Promise<void> {
      try {
        await stream(call);
        this.status = 200;
        this.end("load");
      } catch (error) {
        const status = statusOf(error);

        if (status === null) {
          this.end("error");

          return;
        }

        this.status = status;
        this.end("load");
      }
    }

    private end(type: string): void {
      if (this.ended) {
        return;
      }

      this.ended = true;
      this.fire(type);
    }

    private fire(type: string): void {
      for (const listener of this.listeners.get(type) ?? []) {
        listener();
      }
    }
  };

/**
 * Puts the fake server in front of every test of the file, with a session
 * signed in. Call it at the top of a test file.
 */
export const fakeServer = (): FakeServer => {
  const api: ApiHandler = jest.fn();
  const stream: StreamHandler = jest.fn();

  beforeEach(async () => {
    // What the last test left running lands before this one starts counting.
    await settled();
    await writeSession({
      email: "",
      token: "token",
      userId: "user-under-test",
    });

    jest
      .spyOn(globalThis, "fetch")
      .mockImplementation((input, init) =>
        respond(api, String(input), init ?? {})
      );

    Object.defineProperty(globalThis, "XMLHttpRequest", {
      configurable: true,
      value: streamRequestClass(stream),
      writable: true,
    });
  });

  return { api, stream };
};
