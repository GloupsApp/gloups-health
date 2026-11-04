import type { Readable } from 'node:stream';
import { Stream } from 'effect';
import { HttpServerResponse } from 'effect/http';

export function streamFile(
  stream: Readable,
  headers: Record<string, string>,
): HttpServerResponse.HttpServerResponse {
  return HttpServerResponse.stream(
    Stream.fromAsyncIterable<Uint8Array, Error>(stream, () => new Error('Unable to stream file')),
    { headers },
  );
}
