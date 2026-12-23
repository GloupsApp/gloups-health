import { MOBILE_SCREENS } from "@gloups/contracts";
import type { MobileEvent } from "@gloups/contracts";

const MAX_QUEUED = 100;
const BATCH_SIZE = 20;
const MAX_DURATION_MS = 300_000;

type Report = Pick<MobileEvent, "name" | "operation" | "outcome">;

type Screen = (typeof MOBILE_SCREENS)[number];

export interface TelemetryOptions {
  platform: MobileEvent["platform"];
  release: string;
  /** Sends a batch. Anything but a resolved `true` keeps the events for the next try. */
  send: (body: string) => Promise<boolean>;
  now?: () => Date;
}

/** A route group or `unknown`. Segments, not paths: a path can hold an id. */
export const screenOf = (segments: readonly string[]): Screen | "unknown" => {
  const [first = "index", second = "index"] = segments;
  const route = first === "(tabs)" ? second : first;
  const name = route === "index" ? "home" : route;

  return MOBILE_SCREENS.find((screen) => screen === name) ?? "unknown";
};

/** The API sorts responses into these, so a status never leaves the phone. */
export const httpOutcome = (status: number): MobileEvent["outcome"] => {
  if (status >= 500) {
    return "http_5xx";
  }

  if (status >= 400) {
    return "http_4xx";
  }

  if (status >= 300) {
    return "http_3xx";
  }

  return "http_2xx";
};

/** Best effort: nothing here throws, and a full queue drops events and counts them. */
export const createTelemetry = ({
  platform,
  release,
  send,
  now = () => new Date(),
}: TelemetryOptions) => {
  const queue: unknown[] = [];
  let dropped = 0;
  let sending = false;

  const entry = (
    report: Report,
    extra: { durationMs?: number; count?: number } = {}
  ) => ({
    ...report,
    platform,
    release,
    timestamp: now().toISOString(),
    ...extra,
  });

  const track = (report: Report, durationMs?: number) => {
    if (queue.length >= MAX_QUEUED) {
      dropped += 1;

      return;
    }

    const bounded =
      durationMs === undefined
        ? undefined
        : Math.min(MAX_DURATION_MS, Math.max(0, Math.round(durationMs)));

    queue.push(
      entry(report, bounded === undefined ? {} : { durationMs: bounded })
    );
  };

  const flush = async () => {
    if (sending) {
      return;
    }

    if (dropped > 0 && queue.length < MAX_QUEUED) {
      queue.push(
        entry(
          { name: "queue_dropped", operation: "queue", outcome: "dropped" },
          // A bounded number, like every field an event carries.
          { count: Math.min(10_000, dropped) }
        )
      );
      dropped = 0;
    }

    if (queue.length === 0) {
      return;
    }

    sending = true;
    const events = queue.slice(0, BATCH_SIZE);

    try {
      if (await send(JSON.stringify({ events }))) {
        queue.splice(0, events.length);
      }
    } catch {
      // The events stay queued for the next try.
    } finally {
      sending = false;
    }
  };

  return { flush, queued: () => queue.length, track };
};
