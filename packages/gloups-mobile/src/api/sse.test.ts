import { SseDecoder, streamSse } from "./sse";
import type { SseRequest } from "./sse";

/** Answers with one body once sent, the way XMLHttpRequest calls its listeners. */
class FakeRequest implements SseRequest {
  readonly responseText: string;
  readonly status = 200;
  readonly sentHeaders = new Map<string, string>();
  opened: string | null = null;
  private readonly listeners = new Map<string, () => void>();

  constructor(responseText: string) {
    this.responseText = responseText;
  }

  open(method: "POST", url: string) {
    this.opened = `${method} ${url}`;
  }

  setRequestHeader(name: string, value: string) {
    this.sentHeaders.set(name, value);
  }

  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }

  abort() {
    this.listeners.get("abort")?.();
  }

  send() {
    setTimeout(() => this.listeners.get("load")?.(), 0);
  }
}

describe("SseDecoder", () => {
  it("reads a complete message", () => {
    const decoder = new SseDecoder();
    expect(decoder.push('event: item\ndata: {"a":1}\n\n')).toEqual([
      { data: '{"a":1}', event: "item" },
    ]);
  });

  it("holds back a message that has not been terminated", () => {
    const decoder = new SseDecoder();
    expect(decoder.push('event: item\ndata: {"a"')).toEqual([]);
    expect(decoder.push(":1}\n\n")).toEqual([
      { data: '{"a":1}', event: "item" },
    ]);
  });

  it("reads several messages arriving together", () => {
    const decoder = new SseDecoder();

    const messages = decoder.push(
      "event: item\ndata: 1\n\nevent: item\ndata: 2\n\n"
    );

    expect(messages).toEqual([
      { data: "1", event: "item" },
      { data: "2", event: "item" },
    ]);
  });

  it("defaults the event name when the server omits it", () => {
    const decoder = new SseDecoder();
    expect(decoder.push("data: hello\n\n")).toEqual([
      { data: "hello", event: "message" },
    ]);
  });

  it("joins a data field split over several lines", () => {
    const decoder = new SseDecoder();
    expect(
      decoder.push("event: done\ndata: line one\ndata: line two\n\n")
    ).toEqual([{ data: "line one\nline two", event: "done" }]);
  });

  it("ignores a block that carries no data", () => {
    const decoder = new SseDecoder();
    expect(decoder.push(": keep-alive comment\n\n")).toEqual([]);
  });
});

describe("streamSse", () => {
  it("fails, rather than hanging, when a handler throws on what arrived", async () => {
    const request = new FakeRequest("event: done\ndata: {not json\n\n");

    await expect(
      streamSse({
        body: {},
        headers: {},
        onMessage: (message) => JSON.parse(message.data),
        request,
        url: "http://api/stream",
      })
    ).rejects.toThrow(SyntaxError);
    expect(request.opened).toBe("POST http://api/stream");
  });
});
