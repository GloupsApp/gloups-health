import { mobileTelemetryAcceptedSchema } from "@gloups/shared/contracts";
import type { MobileTelemetryEvent } from "@gloups/shared/contracts";

import type { TelemetryFetch } from "./telemetry-fetch";

interface PendingEvent {
  event: MobileTelemetryEvent;
  addedAt: number;
  attempts: number;
}

export interface TelemetryQueueOptions {
  endpoint: string;
  fetch: TelemetryFetch;
  now?: () => number;
  schedule?: (
    callback: () => void,
    delay: number
  ) => ReturnType<typeof setTimeout>;
  cancel?: (timer: ReturnType<typeof setTimeout>) => void;
}

const capacity = 100;
const batchSize = 20;
const maximumAge = 60 * 60 * 1000;
const maximumAttempts = 5;

/** Operational events only. No account data or credentials enter this queue. */
class MobileTelemetryQueue {
  private pending: PendingEvent[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight = 0;
  private stopped = false;
  private dropped = 0;
  private retryDelay = 1000;
  private notBefore = 0;
  private readonly endpoint: string;
  private readonly send: TelemetryFetch;
  private readonly now: () => number;
  private readonly schedule: NonNullable<TelemetryQueueOptions["schedule"]>;
  private readonly cancel: NonNullable<TelemetryQueueOptions["cancel"]>;

  constructor(options: TelemetryQueueOptions) {
    this.endpoint = options.endpoint;
    this.send = options.fetch;
    this.now = options.now ?? Date.now;
    this.schedule = options.schedule ?? setTimeout;
    this.cancel = options.cancel ?? clearTimeout;
  }

  private arrange(delay = 5000) {
    if (this.stopped || this.timer !== undefined || this.pending.length === 0) {
      return;
    }

    this.timer = this.schedule(
      () => {
        this.timer = undefined;
        void this.flush();
      },
      Math.max(delay, this.notBefore - this.now())
    );
  }

  async flush() {
    if (this.inFlight > 0 || this.stopped) {
      return;
    }

    if (this.now() < this.notBefore) {
      this.arrange(this.notBefore - this.now());

      return;
    }

    if (this.timer !== undefined) {
      this.cancel(this.timer);
      this.timer = undefined;
    }

    const fresh = this.pending.filter(
      (item) => this.now() - item.addedAt <= maximumAge
    );

    this.dropped += this.pending.length - fresh.length;
    this.pending = fresh;

    if (this.pending.length === 0) {
      return;
    }

    const batch = this.pending.splice(0, batchSize);
    this.inFlight = batch.length;
    const controller = new AbortController();
    const timeout = this.schedule(() => controller.abort(), 5000);
    let retry = true;

    try {
      const response = await this.send(this.endpoint, {
        body: JSON.stringify({
          events: batch.map((item) => item.event),
          schemaVersion: 1,
        }),
        credentials: "omit",
        headers: { "content-type": "application/json" },
        method: "POST",
        signal: controller.signal,
      });

      retry = !response.ok;

      if (response.status === 429 || response.status === 503) {
        const value = response.headers.get("retry-after");
        const seconds = Number(value);
        const dateDelay = value ? Date.parse(value) - this.now() : 0;

        const delay =
          Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : dateDelay;

        this.notBefore =
          this.now() +
          Math.max(1000, Math.min(300_000, delay > 0 ? delay : 60_000));
      }

      if (response.ok) {
        retry = !mobileTelemetryAcceptedSchema.safeParse(await response.json())
          .success;
      }

      // Retrying malformed/unauthorized batches cannot repair them.
      if (
        response.status >= 400 &&
        response.status < 500 &&
        ![408, 429].includes(response.status)
      ) {
        this.dropped += batch.length;
        retry = false;
      }
    } catch {
      // Telemetry transport must never change an account operation's result.
    } finally {
      this.cancel(timeout);
      this.inFlight = 0;
    }

    if (this.stopped) {
      return;
    }

    if (retry) {
      const retryable = batch
        .map((item) => ({ ...item, attempts: item.attempts + 1 }))
        .filter((item) => item.attempts < maximumAttempts);

      this.dropped += batch.length - retryable.length;
      const combined = [...retryable, ...this.pending];
      this.dropped += Math.max(0, combined.length - capacity);
      this.pending = combined.slice(-capacity);
      this.arrange(this.retryDelay);
      this.retryDelay = Math.min(this.retryDelay * 2, 60_000);
    } else {
      this.retryDelay = 1000;
      this.notBefore = 0;
      this.arrange();
    }
  }

  enqueue(event: MobileTelemetryEvent) {
    if (this.stopped) {
      return;
    }

    if (this.pending.length + this.inFlight >= capacity) {
      this.pending.shift();
      this.dropped += 1;
    }

    this.pending.push({ addedAt: this.now(), attempts: 0, event });
    this.arrange();
  }

  stats() {
    return {
      dropped: this.dropped,
      pending: this.pending.length,
      sending: this.inFlight > 0,
    };
  }

  canEnqueue() {
    return !this.stopped && this.pending.length + this.inFlight < capacity;
  }

  stop() {
    this.stopped = true;

    if (this.timer !== undefined) {
      this.cancel(this.timer);
      this.timer = undefined;
    }

    this.pending = [];
  }
}

export const createTelemetryQueue = (options: TelemetryQueueOptions) =>
  new MobileTelemetryQueue(options);
