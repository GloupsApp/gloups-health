import type { MobileTelemetryEvent } from "@gloups/shared/contracts";

const WINDOW_MS = 60_000;
const MAX_CLIENTS = 1000;
const MAX_CLIENT_BATCHES = 30;
const MAX_TOTAL_BATCHES = 300;

interface Window {
  count: number;
  expires: number;
}

/** Anonymous client reports are bounded, untrusted operational evidence. */
export class MobileTelemetry {
  private readonly clients = new Map<string, Window>();
  private total: Window = { count: 0, expires: 0 };
  private readonly recordEvents: (
    events: readonly MobileTelemetryEvent[]
  ) => void;

  constructor(recordEvents: (events: readonly MobileTelemetryEvent[]) => void) {
    this.recordEvents = recordEvents;
  }

  admit(client: string, now = Date.now()) {
    if (this.total.expires <= now) {
      this.total = { count: 0, expires: now + WINDOW_MS };
    }

    if (this.total.count >= MAX_TOTAL_BATCHES) {
      return false;
    }

    let window = this.clients.get(client);

    if (!window || window.expires <= now) {
      if (this.clients.size >= MAX_CLIENTS) {
        for (const [key, value] of this.clients) {
          if (value.expires <= now) {
            this.clients.delete(key);
          }
        }
      }

      if (this.clients.size >= MAX_CLIENTS && !window) {
        return false;
      }

      window = { count: 0, expires: now + WINDOW_MS };
      this.clients.set(client, window);
    }

    if (window.count >= MAX_CLIENT_BATCHES) {
      return false;
    }

    window.count += 1;
    this.total.count += 1;

    return true;
  }

  record(events: readonly MobileTelemetryEvent[]) {
    this.recordEvents(events);
  }
}
