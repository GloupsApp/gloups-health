import { afterEach, expect, it } from 'bun:test';
import { Effect, FileSystem, Layer, Record, Stream } from 'effect';
import { Etag, HttpPlatform, HttpServerResponse } from 'effect/http';
import { gzipSync } from 'node:zlib';
import { sendBinary } from './binary';

const gzipped = new Uint8Array(gzipSync('plain sqlite'));
const PlatformResponse = globalThis.Response;

afterEach(() => {
  globalThis.Response = PlatformResponse;
});

/** Bun has no `encodeBody`, so what Cloudflare would read is kept on the way in. */
const keepInits = () => {
  const inits: unknown[] = [];
  globalThis.Response = class extends PlatformResponse {
    constructor(body?: BodyInit | null, init?: ResponseInit) {
      super(body, init);
      inits.push(init);
    }
  } as typeof Response;
  return inits;
};

it('sends a stored gzipped file as it is, and tells Cloudflare not to gzip it again', () =>
  Effect.gen(function* () {
    const inits = keepInits();
    const sent = yield* sendBinary(
      { _tag: 'Stream', stream: Stream.make(gzipped), contentLength: gzipped.length },
      { 'content-type': 'application/vnd.sqlite3', 'content-encoding': 'gzip' },
      'catalog_not_built',
    );
    expect(inits).toMatchObject([{ encodeBody: 'manual' }]);

    const response = HttpServerResponse.toWeb(sent);
    expect(Record.fromEntries(response.headers)).toEqual({
      'content-encoding': 'gzip',
      'content-length': String(gzipped.length),
      'content-type': 'application/vnd.sqlite3',
    });
    const bytes = yield* Effect.promise(() => response.arrayBuffer());
    expect(new Uint8Array(bytes)).toEqual(gzipped);
  }).pipe(
    Effect.provide(HttpPlatform.layer.pipe(Layer.provide([Etag.layer, FileSystem.layerNoop({})]))),
    Effect.runPromise,
  ));
