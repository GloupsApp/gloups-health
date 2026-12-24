import { Array as Arr, Order, Record as Rec, Result, Schema } from 'effect';

/** SHA-256, in hexadecimal. */
export function digestOf(text: string): Promise<string> {
  return crypto.subtle
    .digest('SHA-256', new TextEncoder().encode(text))
    .then((digest) => Buffer.from(digest).toString('hex'));
}

const encoded = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));

export const toJson = (value: unknown) => Result.getOrThrow(encoded(value));

/** One value as one text, whatever order its keys and what holds them came in. */
export function canonical(value: unknown): string {
  if (Arr.isArray(value)) return `[${Arr.join(Arr.map(value, canonical), ',')}]`;
  if (typeof value !== 'object' || value === null) return toJson(value);
  const entries = Arr.sortWith(Rec.toEntries({ ...value }), ([key]) => key, Order.String);
  return `{${Arr.join(Arr.map(entries, ([key, held]) => `${toJson(key)}:${canonical(held)}`), ',')}}`;
}
