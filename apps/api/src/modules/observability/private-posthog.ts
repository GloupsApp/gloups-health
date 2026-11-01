import { setTimeout as delay } from "node:timers/promises";

import { PostHog } from "posthog-node";

// The SDK's automatic flush and shutdown print rejected collector responses.
// Catch its flush boundaries so private response bodies never reach logs.
export class PrivatePostHog extends PostHog {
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
    const started = Date.now();
    const timer = new AbortController();

    const shutdown = async () => {
      // Settle failed automatic flushes before the SDK joins its pending queue;
      // that join otherwise prints rejected collector responses during shutdown.
      await this.flush();
      await super.shutdown(
        Math.max(0, shutdownTimeoutMs - (Date.now() - started))
      );
    };

    try {
      await Promise.race([
        shutdown().catch(() => {
          // Delivery failures must not interrupt application shutdown.
        }),
        delay(shutdownTimeoutMs, undefined, { signal: timer.signal }).catch(
          () => {
            // Cancelling the deadline after cleanup is expected.
          }
        ),
      ]);
    } catch {
      // Never print collector errors, response bodies or credentials.
    } finally {
      timer.abort();
    }
  }
}
