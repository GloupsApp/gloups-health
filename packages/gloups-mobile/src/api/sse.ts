export interface SseMessage {
  event: string;
  data: string;
}

/**
 * Splits a growing server-sent-events body into messages, keeping whatever
 * trailing fragment has not been terminated yet.
 */
export class SseDecoder {
  private pending = "";

  push(chunk: string): SseMessage[] {
    this.pending += chunk;
    const blocks = this.pending.split("\n\n");
    this.pending = blocks.pop() ?? "";

    return blocks.flatMap((block) => {
      let event = "message";
      const data: string[] = [];

      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) {
          event = line.slice("event:".length).trim();
        } else if (line.startsWith("data:")) {
          data.push(line.slice("data:".length).trim());
        }
      }

      return data.length > 0 ? [{ data: data.join("\n"), event }] : [];
    });
  }
}

/** The part of XMLHttpRequest a stream uses, so a test can stand in for it. */
export interface SseRequest {
  readonly responseText: string;
  readonly status: number;
  open: (method: "POST", url: string) => void;
  setRequestHeader: (name: string, value: string) => void;
  addEventListener: (
    type: "progress" | "load" | "error" | "timeout" | "abort",
    listener: () => void
  ) => void;
  abort: () => void;
  send: (body: string) => void;
}

export interface StreamOptions {
  url: string;
  body: unknown;
  headers: Record<string, string>;
  onMessage: (message: SseMessage) => void;
  signal?: { aborted: boolean; onAbort: (cancel: () => void) => void };
  /** The request to read through; a real XMLHttpRequest unless a test passes one. */
  request?: SseRequest;
}

/** Opens the request and settles through `resolve` and `reject`. */
const openStream = (
  options: StreamOptions,
  resolve: () => void,
  reject: (error: Error) => void
): void => {
  const decoder = new SseDecoder();
  const request = options.request ?? new XMLHttpRequest();
  let consumed = 0;

  // A handler that throws, on a body it cannot parse, ends the stream as a
  // failure: left alone, the promise would never settle.
  const drain = (): boolean => {
    try {
      const chunk = request.responseText.slice(consumed);
      consumed = request.responseText.length;

      for (const message of decoder.push(chunk)) {
        options.onMessage(message);
      }

      return true;
    } catch (error) {
      reject(error instanceof Error ? error : new Error("stream_error"));
      request.abort();

      return false;
    }
  };

  request.open("POST", options.url);

  for (const [name, value] of Object.entries(options.headers)) {
    request.setRequestHeader(name, value);
  }

  request.setRequestHeader("content-type", "application/json");
  request.setRequestHeader("accept", "text/event-stream");

  request.addEventListener("progress", () => {
    drain();
  });

  request.addEventListener("load", () => {
    if (!drain()) {
      return;
    }

    // A status at all means the server answered: that is not a network
    // problem, whatever the status says.
    if (request.status >= 400) {
      reject(new Error(`api_error_${request.status}`));
    } else {
      resolve();
    }
  });

  request.addEventListener("error", () => reject(new Error("network_error")));
  request.addEventListener("timeout", () => reject(new Error("network_error")));
  request.addEventListener("abort", () => resolve());

  if (options.signal?.aborted) {
    resolve();

    return;
  }

  options.signal?.onAbort(() => request.abort());
  request.send(JSON.stringify(options.body));
};

/**
 * React Native has no streaming fetch, but XMLHttpRequest exposes the response
 * as it grows, which is enough to read events one by one.
 */
export const streamSse = (options: StreamOptions): Promise<void> => {
  const { promise, reject, resolve } = Promise.withResolvers<undefined>();

  // A request that fails to open rejects, as it did inside a promise executor.
  try {
    openStream(options, () => resolve(undefined), reject);
  } catch (error) {
    reject(error instanceof Error ? error : new Error("stream_error"));
  }

  return promise;
};
