import { Cause, Data, Exit, Option, Tracer } from 'effect';
import { dual } from 'effect/Function';

/**
 * Everything a span may say. Effect records the URL with its query, the user
 * agent, the client address and SQL text, and a model call records its prompt,
 * so anything not named here stays on the server.
 */
const KEPT_ATTRIBUTES = new Set([
  'db.operation.name',
  'db.system.name',
  'dependency.finish_reason',
  'dependency.name',
  'dependency.operation',
  'dependency.outcome',
  'dependency.provider',
  'error.type',
  'gen_ai.usage.input_tokens',
  'gen_ai.usage.output_tokens',
  'gloups.operation',
  'gloups.outcome',
  'http.request.method',
  'http.response.status_code',
  'http.route',
]);
const MAX_VALUE_LENGTH = 128;
const FAILURE_KIND = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

function isKept(key: string, value: unknown) {
  if (!KEPT_ATTRIBUTES.has(key)) return false;
  if (typeof value === 'string') return value.length <= MAX_VALUE_LENGTH;
  return typeof value === 'number' || typeof value === 'boolean';
}

/** A failure's name, never its message: messages quote what they failed on. */
export function failureKind(cause: Cause.Cause<unknown>) {
  const failure = Cause.squash(cause);
  const tag = typeof failure === 'object' && failure !== null && '_tag' in failure ? failure._tag : undefined;
  const name = tag ?? (failure instanceof Error ? failure.name : undefined);
  return typeof name === 'string' && FAILURE_KIND.test(name) ? name : 'Error';
}

/** Stands in for a failure at export, so the exporter has only its kind to report. */
class PrivateFailure extends Data.Error<{ readonly message: string }> {
  constructor(kind: string) {
    super({ message: kind });
    this.name = kind;
    this.stack = kind;
  }
}

class PrivateSpan implements Tracer.Span {
  readonly _tag = 'Span';
  readonly name: string;
  readonly spanId: string;
  readonly traceId: string;
  readonly parent: Tracer.Span['parent'];
  readonly annotations: Tracer.Span['annotations'];
  readonly links: Tracer.Span['links'];
  readonly sampled: boolean;
  readonly kind: Tracer.SpanKind;
  readonly span: Tracer.Span;

  constructor(span: Tracer.Span) {
    this.span = span;
    this.name = span.name;
    this.spanId = span.spanId;
    this.traceId = span.traceId;
    this.parent = span.parent;
    this.annotations = span.annotations;
    this.links = span.links;
    this.sampled = span.sampled;
    this.kind = span.kind;
  }

  get status() {
    return this.span.status;
  }

  get attributes() {
    return this.span.attributes;
  }

  attribute(key: string, value: unknown) {
    if (isKept(key, value)) this.span.attribute(key, value);
  }

  event() {
    return undefined;
  }

  addLinks() {
    return undefined;
  }

  end(endTime: bigint, exit: Exit.Exit<unknown, unknown>) {
    if (Exit.isSuccess(exit) || Cause.hasInterruptsOnly(exit.cause)) {
      this.span.end(endTime, exit);
      return;
    }
    const kind = failureKind(exit.cause);
    this.span.attribute('error.type', kind);
    this.span.end(endTime, Exit.die(new PrivateFailure(kind)));
  }
}

/**
 * Wraps the exporting tracer so only what is listed above can leave. Trace
 * context sent by a client is ignored: it would let anyone choose a trace or
 * turn sampling off, so every request starts its own trace.
 */
export const privateTracer: {
  (tracer: Tracer.Tracer, sampleRatio: number, draw?: () => number): Tracer.Tracer;
  (sampleRatio: number, draw?: () => number): (tracer: Tracer.Tracer) => Tracer.Tracer;
} = dual(
  // Only the pipeable form starts with the ratio.
  (args) => typeof args[0] !== 'number',
  (tracer: Tracer.Tracer, sampleRatio: number, draw: () => number = Math.random): Tracer.Tracer =>
    Tracer.make({
      span(options) {
        const remote = Option.isSome(options.parent) && options.parent.value._tag === 'ExternalSpan';
        const root = remote || Option.isNone(options.parent);
        return new PrivateSpan(
          tracer.span({
            ...options,
            parent: remote ? Option.none() : options.parent,
            links: [],
            sampled: root ? (remote || options.sampled) && draw() < sampleRatio : options.sampled,
          }),
        );
      },
      context: tracer.context,
    }),
);
