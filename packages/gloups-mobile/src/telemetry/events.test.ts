import { mobileEventBatchSchema, safeParse } from "@gloups/contracts";

import { createTelemetry, httpOutcome, screenOf } from "./events";

const report = {
  name: "screen",
  operation: "meal",
  outcome: "success",
} as const;

const setup = (
  send: (body: string) => Promise<boolean> = () => Promise.resolve(true)
) => {
  const sent: string[] = [];

  const telemetry = createTelemetry({
    now: () => new Date("2026-11-06T10:00:00.000Z"),
    platform: "ios",
    release: "0.1.0",
    send: (body) => {
      sent.push(body);

      return send(body);
    },
  });

  return { sent, telemetry };
};

/** Flushes again and again, each once the one before has settled. */
const flushInTurn = async (
  telemetry: ReturnType<typeof createTelemetry>,
  times: number
): Promise<void> => {
  if (times === 0) {
    return;
  }

  await telemetry.flush();
  await flushInTurn(telemetry, times - 1);
};

describe("screenOf", () => {
  it("names a tab by its route", () => {
    expect(screenOf(["(tabs)", "settings"])).toBe("settings");
    expect(screenOf(["(tabs)"])).toBe("home");
    expect(screenOf([])).toBe("home");
  });

  it("keeps only the route group, so an id in the path never leaves", () => {
    expect(screenOf(["meal", "6f1a4545-f057"])).toBe("meal");
  });

  it("calls anything it does not know unknown", () => {
    expect(screenOf(["private-note"])).toBe("unknown");
  });
});

describe("httpOutcome", () => {
  it("sorts a status into its class", () => {
    expect([204, 301, 404, 503].map(httpOutcome)).toEqual([
      "http_2xx",
      "http_3xx",
      "http_4xx",
      "http_5xx",
    ]);
  });
});

describe("createTelemetry", () => {
  it("sends what the contract accepts", async () => {
    const { telemetry, sent } = setup();
    telemetry.track(report, 120.4);
    await telemetry.flush();

    expect(
      safeParse(mobileEventBatchSchema, JSON.parse(sent[0] ?? "{}")).success
    ).toBe(true);
    expect(JSON.parse(sent[0] ?? "{}").events[0]).toMatchObject({
      ...report,
      durationMs: 120,
    });
    expect(telemetry.queued()).toBe(0);
  });

  it("bounds a duration to what the contract takes", async () => {
    const { telemetry, sent } = setup();
    telemetry.track(report, 9_000_000);
    await telemetry.flush();

    expect(JSON.parse(sent[0] ?? "{}").events[0].durationMs).toBe(300_000);
  });

  it("sends at most one batch at a time", async () => {
    const { telemetry, sent } = setup();

    for (let index = 0; index < 25; index += 1) {
      telemetry.track(report);
    }

    await telemetry.flush();

    expect(JSON.parse(sent[0] ?? "{}").events).toHaveLength(20);
    expect(telemetry.queued()).toBe(5);
  });

  it("keeps events through a failed send, and never throws", async () => {
    const { telemetry } = setup(() => Promise.reject(new Error("offline")));
    telemetry.track(report);

    await expect(telemetry.flush()).resolves.toBeUndefined();
    expect(telemetry.queued()).toBe(1);
  });

  it("caps the queue and reports what it lost", async () => {
    const { telemetry, sent } = setup();

    for (let index = 0; index < 103; index += 1) {
      telemetry.track(report);
    }

    expect(telemetry.queued()).toBe(100);

    await telemetry.flush();
    await flushInTurn(telemetry, 5);

    const events = sent.flatMap((body) => {
      const batch: { events: { name: string; count?: number }[] } =
        JSON.parse(body);

      return batch.events;
    });

    expect(events.find((event) => event.name === "queue_dropped")?.count).toBe(
      3
    );
  });
});
