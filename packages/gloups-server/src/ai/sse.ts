import type { Logger } from '../logger';

const encoder = new TextEncoder();

export function event(name: string, data: unknown): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function typedEvent(value: { type: string }): string {
  return event(value.type, value);
}

interface EventStreamOptions<Value, Done> {
  readonly event: (value: Value) => string;
  readonly done?: (value: Done) => string;
  readonly first?: IteratorResult<Value, Done>;
  readonly heartbeat?: string;
  readonly onError?: (error: unknown) => string;
}

export function eventStream<Value, Done>(
  run: AsyncIterator<Value, Done, void>,
  options: EventStreamOptions<Value, Done>,
): Response {
  let first = options.first;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  function stop() {
    closed = true;
    clearInterval(heartbeat);
  }

  function release() {
    void run.return?.().catch(() => {});
  }

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (options.heartbeat === undefined) return;
      const pulse = encoder.encode(`: ${options.heartbeat}\n\n`);
      heartbeat = setInterval(() => {
        if (!closed && (controller.desiredSize ?? 0) > 0) controller.enqueue(pulse);
      }, 15_000);
    },
    async pull(controller) {
      try {
        const step = first ?? (await run.next());
        first = undefined;
        if (closed) return;
        if (!step.done) {
          controller.enqueue(encoder.encode(options.event(step.value)));
          return;
        }
        if (options.done) controller.enqueue(encoder.encode(options.done(step.value)));
      } catch (error) {
        if (closed) return;
        const code = options.onError?.(error) ?? 'stream_failed';
        controller.enqueue(encoder.encode(event('error', { code })));
        release();
      }
      stop();
      controller.close();
    },
    cancel() {
      stop();
      release();
    },
  });

  return new Response(body, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  });
}

export async function preflightEvents(
  run: AsyncGenerator<{ type: string }>,
  logger: Logger,
): Promise<Response> {
  await run.next();
  return eventStream(run, {
    event: typedEvent,
    heartbeat: 'still cooking',
    onError(error) {
      logger.error(`Stream failed: ${String(error)}`);
      return 'stream_failed';
    },
  });
}
