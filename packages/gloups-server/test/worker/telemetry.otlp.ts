import { Array as Arr, Option, pipe, Record as Rec, Schema } from 'effect';
import type { OtlpTracer } from 'effect/observability';

/** What a collector received: one signal per address, as it came. */
export interface Received {
  readonly path: string;
  readonly headers: Headers;
  readonly body: Uint8Array;
}

/** A Protocol Buffers field: its number, and its bytes, or its number when it is not a length of them. */
type Field = readonly [number: number, value: Uint8Array | number];

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** Reads one message by hand: Effect writes this format and reads none of it. */
function fieldsOf(bytes: Uint8Array): Field[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fields: Field[] = [];
  let at = 0;
  const varint = () => {
    let value = 0;
    let scale = 1;
    while (true) {
      const byte = view.getUint8(at);
      at += 1;
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
      scale *= 0x80;
    }
  };
  while (at < bytes.length) {
    const tag = varint();
    const wire = tag & 7;
    const number = tag >>> 3;
    if (wire === 0) {
      fields.push([number, varint()]);
    } else if (wire === 1) {
      fields.push([number, view.getFloat64(at, true)]);
      at += 8;
    } else {
      const length = varint();
      fields.push([number, bytes.subarray(at, at + length)]);
      at += length;
    }
  }
  return fields;
}

const under = (bytes: Uint8Array, number: number) =>
  Arr.flatMap(fieldsOf(bytes), ([field, value]) => (field === number && typeof value !== 'number' ? [value] : []));

const numberIn = (bytes: Uint8Array, number: number) =>
  Arr.findFirst(fieldsOf(bytes), ([field]) => field === number).pipe(
    Option.map(([, value]) => value),
    Option.getOrUndefined,
  );

const labelsOf = (attributes: readonly Uint8Array[]) =>
  Rec.fromIterableWith(attributes, (attribute): [string, string] => [
    Arr.join(Arr.map(under(attribute, 1), text), ''),
    Arr.join(
      Arr.flatMap(under(attribute, 2), (value) => Arr.map(under(value, 1), text)),
      '',
    ),
  ]);

/** Every point of every metric, from `opentelemetry/proto/metrics/v1/metrics.proto`. */
export const pointsOf = (received: readonly Received[]) =>
  pipe(
    received,
    Arr.filter(({ path }) => path === '/v1/metrics'),
    Arr.flatMap(({ body }) => under(body, 1)),
    Arr.flatMap((resource) => under(resource, 2)),
    Arr.flatMap((scope) => under(scope, 2)),
    Arr.flatMap((metric) => {
      const name = Arr.join(Arr.map(under(metric, 1), text), '');
      // A gauge, a sum and a histogram: the third names its fields apart.
      const plain = Arr.flatMap([5, 7], (kind) => under(metric, kind));
      const histogram = under(metric, 9);
      const delta = Arr.every([...under(metric, 7), ...histogram], (data) => numberIn(data, 2) === 1);
      return [
        ...pipe(
          plain,
          Arr.flatMap((data) => under(data, 1)),
          Arr.map((point) => ({ name, delta, labels: labelsOf(under(point, 7)), value: numberIn(point, 4) })),
        ),
        ...pipe(
          histogram,
          Arr.flatMap((data) => under(data, 1)),
          Arr.map((point) => ({ name, delta, labels: labelsOf(under(point, 9)), value: numberIn(point, 4) })),
        ),
      ];
    }),
  );

export type Point = ReturnType<typeof pointsOf>[number];

const fromJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const jsonAt = (received: readonly Received[], path: string) =>
  pipe(
    received,
    Arr.filter((one) => one.path === path),
    Arr.map(({ body }) => Option.getOrThrow(fromJson(text(body)))),
  );

export const spansOf = (received: readonly Received[]) =>
  Arr.flatMap(jsonAt(received, '/v1/traces') as OtlpTracer.TraceData[], ({ resourceSpans }) =>
    Arr.flatMap(resourceSpans, ({ scopeSpans }) => Arr.flatMap(scopeSpans, ({ spans }) => spans)),
  );

interface Line {
  readonly severityText: string;
  readonly traceId?: string;
  readonly body?: unknown;
  readonly attributes: OtlpTracer.OtlpSpan['attributes'];
}

export const linesOf = (received: readonly Received[]) =>
  Arr.flatMap(
    jsonAt(received, '/v1/logs') as { resourceLogs: { scopeLogs: { logRecords: Line[] }[] }[] }[],
    ({ resourceLogs }) =>
      Arr.flatMap(resourceLogs, ({ scopeLogs }) => Arr.flatMap(scopeLogs, ({ logRecords }) => logRecords)),
  );

/** Reads one attribute of a span or a line, when it has it. */
export const valueOf =
  (name: string) =>
  (attributes: OtlpTracer.OtlpSpan['attributes'] = []) =>
    Arr.findFirst(attributes, ({ key }) => key === name).pipe(
      Option.map(({ value }) => value.stringValue ?? value.intValue ?? value.doubleValue),
      Option.getOrUndefined,
    );
