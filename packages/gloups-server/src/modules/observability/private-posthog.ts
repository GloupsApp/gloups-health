import { setTimeout as delay } from "node:timers/promises";

import { PostHog } from "posthog-node";
import type { PostHogOptions } from "posthog-node";

// The SDK's automatic flush and shutdown print rejected collector responses.
// Catch its flush boundaries so private response bodies never reach logs.
export class PrivatePostHog extends PostHog {
  private readonly transport: AbortController;
  private shutdownTask: Promise<void> | undefined;

  constructor(projectToken: string, options: PostHogOptions = {}) {
    const transport = new AbortController();
    const send: NonNullable<PostHogOptions["fetch"]> = options.fetch ?? fetch;

    super(projectToken, {
      ...options,
      fetch: async (url, request) => {
        const signal = request.signal
          ? AbortSignal.any([request.signal, transport.signal])
          : transport.signal;

        signal.throwIfAborted();
        const response = await send(url, { ...request, signal });

        // Error bodies are never diagnostic input. Release their sockets without
        // letting the SDK read or print arbitrary collector response content.
        if (response.status >= 300) {
          void response.body?.cancel().catch(() => {
            // Aborting the transport also releases a body already being closed.
          });
        }

        return response;
      },
    });

    this.transport = transport;
    this._logger.critical = () => {
      // SDK timeout messages bypass the application's structured logger.
    };
  }

  protected override async flushAutomatic() {
    try {
      await super.flushAutomatic();
    } catch {
      // Automatic delivery has the same privacy boundary as explicit flushes.
    }
  }

  override async flush() {
    try {
      await super.flush();
    } catch {
      // Delivery remains best effort; the SDK owns its bounded queue and retries.
    }
  }

  override async shutdown(shutdownTimeoutMs = 5000) {
    this.shutdownTask ??= this.stop(shutdownTimeoutMs);

    await this.shutdownTask;
  }

  private async stop(shutdownTimeoutMs: number) {
    const deadline = Date.now() + shutdownTimeoutMs;
    const timer = new AbortController();

    const shutdown = async () => {
      // Settle failed automatic flushes before the SDK joins its pending queue;
      // that join otherwise prints rejected collector responses during shutdown.
      await this.flush();

      if (!this.transport.signal.aborted && Date.now() < deadline) {
        await super.shutdown(deadline - Date.now());
      }
    };

    try {
      await Promise.race([
        shutdown().catch(() => {
          // Delivery failures must not interrupt application shutdown.
        }),
        delay(shutdownTimeoutMs, undefined, { signal: timer.signal })
          .then(() => this.transport.abort())
          .catch(() => {
            // Cancelling the deadline after cleanup is expected.
          }),
      ]);
    } catch {
      // Never print collector errors, response bodies or credentials.
    } finally {
      timer.abort();
      this.transport.abort();
    }
  }
}
