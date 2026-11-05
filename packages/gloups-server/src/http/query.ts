import { Schema, SchemaTransformation } from 'effect';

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
