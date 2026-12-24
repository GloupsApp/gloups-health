import { Effect, Stream } from 'effect';
import { dual } from 'effect/Function';
import { type HttpPlatform, HttpServerResponse } from 'effect/http';
import type { BinarySource } from '../shared/domain/binary';
import { NotFound } from './errors';

/** Sends a binary source from either local disk or an object-storage stream. */
type Sent = Effect.Effect<HttpServerResponse.HttpServerResponse, NotFound, HttpPlatform.HttpPlatform>;

/** Cloudflare gzips a body whose headers say gzip, unless told the body already is. */
const sentAsStored = (
  headers: Record<string, string>,
  contentLength: number | undefined,
): ResponseInit & { readonly encodeBody: 'manual' } => ({
  encodeBody: 'manual',
  headers: contentLength === undefined ? headers : { ...headers, 'content-length': String(contentLength) },
});

export const sendBinary: {
  (headers: Record<string, string>, message: string): (source: BinarySource) => Sent;
  (source: BinarySource, headers: Record<string, string>, message: string): Sent;
} = dual(3, (source: BinarySource, headers: Record<string, string>, message: string): Sent => {
  switch (source._tag) {
    case 'File':
      return HttpServerResponse.file(source.path, { headers }).pipe(Effect.mapError(() => NotFound.make({ message })));
    case 'Bytes':
      return Effect.succeed(HttpServerResponse.uint8Array(source.bytes, { headers }));
    case 'Stream':
      return Effect.map(Stream.toReadableStreamEffect(source.stream), (body) =>
        HttpServerResponse.raw(new Response(body, sentAsStored(headers, source.contentLength))),
      );
  }
});
