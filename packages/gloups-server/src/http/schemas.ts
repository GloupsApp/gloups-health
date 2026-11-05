import { Schema, SchemaTransformation } from 'effect';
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
