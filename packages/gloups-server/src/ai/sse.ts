import type { Logger } from '@nestjs/common';
import type { Response } from 'express';

/**
 * Writes a generator out as server-sent events. Its first step, the quota
 * check, runs before the headers, so a refusal there is a plain HTTP error
 * rather than one buried in the stream.
 */
export async function pipeEvents(
  run: AsyncGenerator<{ type: string }>,
  response: Response,
  logger: Logger,
): Promise<void> {
  await run.next();

  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
  });
  response.flushHeaders();
  // The model may think for up to a minute before its first word, and iOS
  // drops a request that has heard nothing for sixty seconds.
  const heartbeat = setInterval(() => response.write(': still cooking\n\n'), 15_000);

  try {
    let step = await run.next();
    while (step.done !== true) {
      response.write(`event: ${step.value.type}\ndata: ${JSON.stringify(step.value)}\n\n`);
      step = await run.next();
    }
  } catch (error) {
    logger.error(`Stream failed: ${String(error)}`);
    response.write(`event: error\ndata: ${JSON.stringify({ code: 'stream_failed' })}\n\n`);
  } finally {
    clearInterval(heartbeat);
    response.end();
  }
}
