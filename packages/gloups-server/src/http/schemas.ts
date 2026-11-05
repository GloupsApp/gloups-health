import { Schema, SchemaTransformation } from 'effect';
import { HttpApiSchema } from 'effect/http-api';
import { text } from '@gloups/contracts';

/** A query value as the first of its repeats, so `?q=a&q=b` reads as `a`. */
export const QueryText = Schema.Array(Schema.String).pipe(
  Schema.decodeTo(
    Schema.String,
    SchemaTransformation.transform({
      decode: ([first = '']) => first,
      encode: (value) => [value],
    }),
  ),
);

/** Sent with a queued request, so a retry after a dropped connection is not counted twice. */
export const RequestId = text(8, 64);

/** A success answered with 201, as every POST that creates something is. */
export function created<S extends Schema.Top>(schema: S) {
  return schema.pipe(HttpApiSchema.status(201));
}

/** Written by `eventStream`, which answers with the response itself. */
export const EventStream = Schema.String.pipe(HttpApiSchema.asText({ contentType: 'text/event-stream' }));

/** A file streamed from disk. */
export function file(contentType: string) {
  return Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array({ contentType }));
}

export const Html = Schema.String.pipe(HttpApiSchema.asText({ contentType: 'text/html' }));

/** How much of an allowance is spent; a null limit means none applies. */
export const QuotaState = Schema.Struct({
  used: Schema.Finite,
  limit: Schema.NullOr(Schema.Finite),
  remaining: Schema.NullOr(Schema.Finite),
});
