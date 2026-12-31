import * as Effect from 'effect/Effect';
import { dual } from 'effect/Function';
import * as Schema from 'effect/Schema';

/*
 * What an answer of the model may hold. The prompts spell these limits out as
 * JSON Schema, so a change here is a change to every prompt.
 */

/**
 * At least `min` long. Effect halves this in JSON Schema, which counts code
 * points where JavaScript counts UTF-16 units, but the model is told the number.
 */
function isAtLeast(min: number) {
  return Schema.isMinLength(min, { toJsonSchema: () => ({ minLength: min }) });
}

/**
 * A string between two lengths. The longest is optional and a number like the
 * shortest, so no pipeable form could tell the two apart: the rest parameter
 * keeps the call as it is.
 */
export function text(min: number, ...[max]: [max?: number]) {
  return max === undefined
    ? Schema.String.check(isAtLeast(min))
    : Schema.String.check(isAtLeast(min), Schema.isMaxLength(max));
}

export function maxText(max: number) {
  return Schema.String.check(Schema.isMaxLength(max));
}

export const nonNegative = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));
export const positive = Schema.Finite.check(Schema.isGreaterThan(0));
export const nonNegativeInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const positiveInt = Schema.Int.check(Schema.isGreaterThan(0));

export const between: {
  (max: number): (min: number) => Schema.Finite;
  (min: number, max: number): Schema.Finite;
} = dual(2, (min: number, max: number): Schema.Finite =>
  Schema.Finite.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max)),
);

export const integerBetween: {
  (max: number): (min: number) => Schema.Int;
  (min: number, max: number): Schema.Int;
} = dual(2, (min: number, max: number): Schema.Int =>
  Schema.Int.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max)),
);

export function integerAtLeast(min: number) {
  return Schema.Int.check(Schema.isGreaterThanOrEqualTo(min));
}

/**
 * A list between two lengths when they matter. It is piped as it is
 * (`Schema.String.pipe(list)`), so it keeps one signature: the lengths come as
 * an optional rest parameter.
 */
export function list<Item extends Schema.Top>(
  item: Item,
  ...[length = {}]: [length?: { readonly min?: number; readonly max?: number }]
) {
  const array = Schema.Array(item);
  if (length.min !== undefined && length.max !== undefined) {
    return array.check(Schema.isMinLength(length.min), Schema.isMaxLength(length.max));
  }
  if (length.min !== undefined) return array.check(Schema.isMinLength(length.min));
  if (length.max !== undefined) return array.check(Schema.isMaxLength(length.max));
  return array;
}

/** Filled in when left out, and marked so the model is told what it can skip. */
export const withDefault: {
  <S extends Schema.Top>(value: S['Encoded']): (schema: S) => Schema.withDecodingDefaultKey<S, never>;
  <S extends Schema.Top>(schema: S, value: S['Encoded']): Schema.withDecodingDefaultKey<S, never>;
} = dual(2, <S extends Schema.Top>(schema: S, value: S['Encoded']) =>
  (schema.annotate({ default: value }) as S).pipe(Schema.withDecodingDefaultKey(Effect.succeed(value))),
);
