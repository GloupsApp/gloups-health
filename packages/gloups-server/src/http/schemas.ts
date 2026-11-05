import { Effect, Schema, SchemaIssue, SchemaTransformation } from 'effect';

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

/** Whatever `new Date` can read, which is what the app and its queued requests send. */
export const CoercedDate = Schema.Any.pipe(
  Schema.decodeTo(
    Schema.Date,
    SchemaTransformation.transformEffect<Date, any>({
      decode: (input) => {
        const date = new Date(input as string);
        return Number.isNaN(date.getTime())
          ? Effect.fail(new SchemaIssue.InvalidValue({ message: 'invalid_date' }))
          : Effect.succeed(date);
      },
      encode: Effect.succeed,
    }),
  ),
);

export function text(min: number, max?: number) {
  return max === undefined
    ? Schema.String.check(Schema.isMinLength(min))
    : Schema.String.check(Schema.isMinLength(min), Schema.isMaxLength(max));
}

export function between(min: number, max: number) {
  return Schema.Finite.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max));
}

export function positiveUpTo(max: number) {
  return Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(max));
}

export function integerBetween(min: number, max: number) {
  return Schema.Int.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max));
}

/** A list the use cases may keep as it is, between two lengths. */
export function list<Item extends Schema.Top>(item: Item, min: number, max: number) {
  return Schema.mutable(Schema.Array(item)).check(Schema.isMinLength(min), Schema.isMaxLength(max));
}

/** Sent with a queued request, so a retry after a dropped connection is not counted twice. */
export const RequestId = text(8, 64);
