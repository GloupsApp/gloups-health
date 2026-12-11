import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import { dual } from 'effect/Function';
import * as Rec from 'effect/Record';
import * as EffectResult from 'effect/Result';
import * as Schema from 'effect/Schema';
import * as SchemaGetter from 'effect/SchemaGetter';
import * as SchemaIssue from 'effect/SchemaIssue';
import * as SchemaParser from 'effect/SchemaParser';
import * as SchemaTransformation from 'effect/SchemaTransformation';

/*
 * Imported by module rather than from `effect`: the app's bundler cannot shake
 * the package root, and that import alone costs the app another 1.6 MB.
 */

export type Result<A> = { success: true; data: A } | { success: false; error: Error };

/**
 * The value, or the error `Schema.decodeUnknownSync` throws: the same message,
 * with the issue as its cause.
 */
function decodeOrThrow<S extends Schema.Decoder<unknown>>(schema: S, input: unknown): S['Type'] {
  const decoded = SchemaParser.decodeUnknownResult(schema)(input);
  if (EffectResult.isFailure(decoded)) throw new Error('Schema validation failed', { cause: decoded.failure });
  return decoded.success;
}

/** Reads a value that must be valid, and throws when it is not; given only the schema, waits for the value. */
export function parse<S extends Schema.Decoder<unknown>>(schema: S): (input: unknown) => S['Type'];
export function parse<S extends Schema.Decoder<unknown>>(schema: S, input: unknown): S['Type'];
export function parse<S extends Schema.Decoder<unknown>>(
  schema: S,
  ...input: [input?: unknown]
): S['Type'] | ((input: unknown) => S['Type']) {
  return input.length === 0 ? (value: unknown) => decodeOrThrow(schema, value) : decodeOrThrow(schema, input[0]);
}

function safeDecode<S extends Schema.Decoder<unknown>>(schema: S, input: unknown): Result<S['Type']> {
  try {
    return { success: true, data: decodeOrThrow(schema, input) };
  } catch (error) {
    return { success: false, error: error as Error };
  }
}

/** Reads a value that may not be valid; given only the schema, waits for the value. */
export function safeParse<S extends Schema.Decoder<unknown>>(schema: S): (input: unknown) => Result<S['Type']>;
export function safeParse<S extends Schema.Decoder<unknown>>(schema: S, input: unknown): Result<S['Type']>;
export function safeParse<S extends Schema.Decoder<unknown>>(
  schema: S,
  ...input: [input?: unknown]
): Result<S['Type']> | ((input: unknown) => Result<S['Type']>) {
  return input.length === 0 ? (value: unknown) => safeDecode(schema, value) : safeDecode(schema, input[0]);
}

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

export function atLeast(min: number) {
  return Schema.Finite.check(Schema.isGreaterThanOrEqualTo(min));
}

export function positiveUpTo(max: number) {
  return Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(max));
}

export const integerBetween: {
  (max: number): (min: number) => Schema.Int;
  (min: number, max: number): Schema.Int;
} = dual(2, (min: number, max: number): Schema.Int =>
  Schema.Int.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max)),
);

export function integerAtLeast(min: number) {
  return Schema.Int.check(Schema.isGreaterThanOrEqualTo(min));
}

/** Null or the schema, so the app can read optional answers without importing Effect. */
export function nullable<S extends Schema.Top>(schema: S) {
  return Schema.NullOr(schema);
}

/**
 * A list callers may keep as it is, between two lengths when they matter. It
 * is piped as it is (`Schema.String.pipe(list)`), so it keeps one signature:
 * the lengths come as an optional rest parameter.
 */
export function list<Item extends Schema.Top>(
  item: Item,
  ...[length = {}]: [length?: { min?: number; max?: number }]
) {
  const array = item.pipe(Schema.Array, Schema.mutable);
  if (length.min !== undefined && length.max !== undefined) {
    return array.check(Schema.isMinLength(length.min), Schema.isMaxLength(length.max));
  }
  if (length.min !== undefined) return array.check(Schema.isMinLength(length.min));
  if (length.max !== undefined) return array.check(Schema.isMaxLength(length.max));
  return array;
}

function defaulted<S extends Schema.Top>(schema: S, value: S['Encoded']) {
  return (schema.annotate({ default: value }) as S).pipe(Schema.withDecodingDefaultKey(Effect.succeed(value)));
}

/**
 * Filled in when left out, and marked so the model is told what it can skip.
 * Given only the schema, waits for the value.
 */
export function withDefault<S extends Schema.Top>(
  schema: S,
): (value: S['Encoded']) => Schema.withDecodingDefaultKey<S, never>;
export function withDefault<S extends Schema.Top>(
  schema: S,
  value: S['Encoded'],
): Schema.withDecodingDefaultKey<S, never>;
export function withDefault<S extends Schema.Top>(
  schema: S,
  ...value: [value?: S['Encoded']]
): Schema.withDecodingDefaultKey<S, never> | ((value: S['Encoded']) => Schema.withDecodingDefaultKey<S, never>) {
  return value.length === 0 ? (given: S['Encoded']) => defaulted(schema, given) : defaulted(schema, value[0]);
}

const KEY_ORDER = ['description', 'default', 'minItems', 'maxItems', 'type', 'anyOf', 'exclusiveMinimum'];

function isPlainType(member: unknown): member is { type: string } {
  return (
    typeof member === 'object' &&
    member !== null &&
    Arr.join(Rec.keys(member as Record<string, unknown>), ',') === 'type'
  );
}

function tidy(value: unknown): unknown {
  if (Arr.isArray(value)) return Arr.map(value, (item) => tidy(item));
  if (typeof value !== 'object' || value === null) return value;
  const { additionalProperties: _open, ...node } = value as Record<string, unknown>;
  const { anyOf } = node;
  if (Arr.isArray(anyOf) && anyOf.length === 2 && Arr.every(anyOf, isPlainType) && anyOf[1].type === 'null') {
    delete node.anyOf;
    node.type = [anyOf[0].type, 'null'];
  }
  const first = Arr.filter(KEY_ORDER, (key) => key in node);
  const rest = Arr.filter(Rec.keys(node), (key) => !KEY_ORDER.includes(key));
  return Rec.fromEntries(Arr.map([...first, ...rest], (key) => [key, tidy(node[key])] as const));
}

/**
 * A schema as the model reads it, inlined in its prompt. Written the same way
 * whatever produced it, so a change here is a change to every prompt.
 */
export function modelSchema(schema: Schema.Top): Record<string, unknown> {
  return tidy(Schema.toJsonSchemaDocument(schema).schema) as Record<string, unknown>;
}

/** Reads as the fallback when the value is unusable, for data this code does not control. */
function withFallback<S extends Schema.Top>(schema: S, fallback: S['Type']) {
  return schema.pipe(Schema.catchDecoding(() => Effect.succeedSome(fallback)));
}

/** Given only the schema, waits for the fallback. */
export function orElse<S extends Schema.Top>(
  schema: S,
): (fallback: S['Type']) => Schema.middlewareDecoding<S, S['DecodingServices']>;
export function orElse<S extends Schema.Top>(
  schema: S,
  fallback: S['Type'],
): Schema.middlewareDecoding<S, S['DecodingServices']>;
export function orElse<S extends Schema.Top>(
  schema: S,
  ...fallback: [fallback?: S['Type']]
):
  | Schema.middlewareDecoding<S, S['DecodingServices']>
  | ((fallback: S['Type']) => Schema.middlewareDecoding<S, S['DecodingServices']>) {
  return fallback.length === 0
    ? (given: S['Type']) => withFallback(schema, given)
    : withFallback(schema, fallback[0]);
}

/**
 * Whatever `new Date` can read, which is what stored rows and queued requests
 * hold. It is written back as an ISO string, so it reads the same in any JSON
 * encoder, not only `JSON.stringify`.
 */
export const coercedDate = Schema.Any.pipe(
  Schema.decodeTo(
    Schema.Date,
    SchemaTransformation.makeTransformation<Date, any>({
      decode: SchemaGetter.compose(
        SchemaGetter.Date<any>(),
        SchemaGetter.transformEffect((date: Date) =>
          Number.isNaN(date.getTime())
            ? Effect.fail(new SchemaIssue.InvalidValue({ message: 'invalid_date' }))
            : Effect.succeed(date),
        ),
      ),
      encode: SchemaGetter.transformEffect((date: Date) => Effect.succeed(date.toISOString())),
    }),
  ),
);
