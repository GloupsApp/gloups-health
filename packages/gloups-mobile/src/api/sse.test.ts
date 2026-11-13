import { SseDecoder, streamSse } from "./sse";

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
  const original = globalThis.XMLHttpRequest;
  afterEach(() => {
    globalThis.XMLHttpRequest = original;
  });

  it("fails, rather than hanging, when a handler throws on what arrived", async () => {
    class FakeRequest {
      responseText = "event: done\ndata: {not json\n\n";
      status = 200;
      onload: (() => void) | null = null;
      onabort: (() => void) | null = null;
      open() {}
      setRequestHeader() {}
      abort() {
        this.onabort?.();
      }
      send() {
        setTimeout(() => this.onload?.(), 0);
      }
    }

    globalThis.XMLHttpRequest = FakeRequest as unknown as typeof XMLHttpRequest;

    await expect(
      streamSse({
        body: {},
        headers: {},
        onMessage: (message) => JSON.parse(message.data),
        url: "http://api/stream",
      })
    ).rejects.toThrow(SyntaxError);
  });
});
