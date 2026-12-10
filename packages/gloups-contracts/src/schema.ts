import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import * as SchemaIssue from 'effect/SchemaIssue';
import * as SchemaTransformation from 'effect/SchemaTransformation';

/*
 * Imported by module rather than from `effect`: the app's bundler cannot shake
 * the package root, and that import alone costs the app another 1.6 MB.
 */

export type Result<A> = { success: true; data: A } | { success: false; error: Error };

/** Reads a value that must be valid, and throws when it is not. */
export function parse<S extends Schema.Decoder<unknown>>(schema: S, input: unknown): S['Type'] {
  return Schema.decodeUnknownSync(schema)(input);
}

/** Reads a value that may not be valid. */
export function safeParse<S extends Schema.Decoder<unknown>>(schema: S, input: unknown): Result<S['Type']> {
  try {
    return { success: true, data: parse(schema, input) };
  } catch (error) {
    return { success: false, error: error as Error };
  }
}

/**
 * At least `min` long. Effect halves this in JSON Schema, which counts code
 * points where JavaScript counts UTF-16 units, but the model is told the number.
 */
function isAtLeast(min: number) {
  return Schema.isMinLength(min, { toJsonSchema: () => ({ minLength: min }) });
}

/** A string between two lengths. */
export function text(min: number, max?: number) {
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

export function between(min: number, max: number) {
  return Schema.Finite.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max));
}

export function atLeast(min: number) {
  return Schema.Finite.check(Schema.isGreaterThanOrEqualTo(min));
}

export function positiveUpTo(max: number) {
  return Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(max));
}

export function integerBetween(min: number, max: number) {
  return Schema.Int.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max));
}

export function integerAtLeast(min: number) {
  return Schema.Int.check(Schema.isGreaterThanOrEqualTo(min));
}

/** Null or the schema, so the app can read optional answers without importing Effect. */
export function nullable<S extends Schema.Top>(schema: S) {
  return Schema.NullOr(schema);
}

/** A list callers may keep as it is, between two lengths when they matter. */
export function list<Item extends Schema.Top>(item: Item, length: { min?: number; max?: number } = {}) {
  const array = item.pipe(Schema.Array, Schema.mutable);
  if (length.min !== undefined && length.max !== undefined) {
    return array.check(Schema.isMinLength(length.min), Schema.isMaxLength(length.max));
  }
  if (length.min !== undefined) return array.check(Schema.isMinLength(length.min));
  if (length.max !== undefined) return array.check(Schema.isMaxLength(length.max));
  return array;
}

/** Filled in when left out, and marked so the model is told what it can skip. */
export function withDefault<S extends Schema.Top>(schema: S, value: S['Encoded']) {
  return (schema.annotate({ default: value }) as S).pipe(Schema.withDecodingDefaultKey(Effect.succeed(value)));
}

const KEY_ORDER = ['description', 'default', 'minItems', 'maxItems', 'type', 'anyOf', 'exclusiveMinimum'];

function isPlainType(member: unknown): member is { type: string } {
  return typeof member === 'object' && member !== null && Object.keys(member).join() === 'type';
}

function tidy(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(tidy);
  if (typeof value !== 'object' || value === null) return value;
  const { additionalProperties: _open, ...node } = value as Record<string, unknown>;
  const { anyOf } = node;
  if (Array.isArray(anyOf) && anyOf.length === 2 && anyOf.every(isPlainType) && anyOf[1].type === 'null') {
    delete node.anyOf;
    node.type = [anyOf[0].type, 'null'];
  }
  const first = KEY_ORDER.filter((key) => key in node);
  const rest = Object.keys(node).filter((key) => !KEY_ORDER.includes(key));
  return Object.fromEntries([...first, ...rest].map((key) => [key, tidy(node[key])]));
}

/**
 * A schema as the model reads it, inlined in its prompt. Written the same way
 * whatever produced it, so a change here is a change to every prompt.
 */
export function modelSchema(schema: Schema.Top): Record<string, unknown> {
  return tidy(Schema.toJsonSchemaDocument(schema).schema) as Record<string, unknown>;
}

/** Reads as the fallback when the value is unusable, for data this code does not control. */
export function orElse<S extends Schema.Top>(schema: S, fallback: S['Type']) {
  return schema.pipe(Schema.catchDecoding(() => Effect.succeedSome(fallback)));
}

/**
 * Whatever `new Date` can read, which is what stored rows and queued requests
 * hold. It is written back as an ISO string, so it reads the same in any JSON
 * encoder, not only `JSON.stringify`.
 */
export const coercedDate = Schema.Any.pipe(
  Schema.decodeTo(
    Schema.Date,
    SchemaTransformation.transformEffect<Date, any>({
      decode: (input) => {
        const date = new Date(input as string);
        return Number.isNaN(date.getTime())
          ? Effect.fail(new SchemaIssue.InvalidValue({ message: 'invalid_date' }))
          : Effect.succeed(date);
      },
      encode: (date) => Effect.succeed(date.toISOString()),
    }),
  ),
);
