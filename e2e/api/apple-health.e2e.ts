import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { startHarness } from "@e2e/api/harness";
import { healthStoragePurpose } from "@gloups/contracts";
import type {
  AppleHealthMovementImport,
  AppleHealthSleepImport,
  AppleHealthWorkoutImport,
  CompanionCommand,
} from "@gloups/contracts";
import {
  createAppleHealthClient,
  createCompanionClient,
} from "@gloups/contracts/client";
import { expect, test } from "e2e";

const policy = (granted: boolean, revision: number): CompanionCommand => ({
  expectedSettingsRevision: revision,
  focus: null,
  kind: "settings",
  requestId: randomUUID(),
  storage: { granted, wordingVersion: healthStoragePurpose.wordingVersion },
});

const register = async (
  harness: Awaited<ReturnType<typeof startHarness>>,
  name: string
) => {
  const input = {
    email: `${randomUUID()}@example.test`,
    name,
    password: `Synthetic-${randomUUID()}`,
  };

  const auth = (path: string) =>
    fetch(`${harness.url}/api/auth/${path}`, {
      body: JSON.stringify(input),
      headers: { "content-type": "application/json", origin: harness.url },
      method: "POST",
    });

  expect((await auth("sign-up/email")).status).toBe(200);

  const message = harness.sink.messages.find(
    (item) => item.recipient === input.email && item.kind === "verification"
  );

  assert.ok(message);
  expect((await fetch(message.url, { redirect: "manual" })).status).toBe(302);
  const response = await auth("sign-in/email");

  expect(response.status).toBe(200);

  return response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
};

test("sleep import preserves source intervals, deduplicates replay and isolates accounts", async () => {
  const harness = await startHarness({ localAppleHealthImports: true });

  try {
    const ownerCookie = await register(harness, "Synthetic sleep");

    const otherCookie = await register(
      harness,
      "Another synthetic sleep account"
    );

    const currentCookie = () => Promise.resolve(ownerCookie);
    const { signal } = new AbortController();
    const sleep = createAppleHealthClient(harness.url, currentCookie);
    const otherSession = () => Promise.resolve(otherCookie);
    const otherSleep = createAppleHealthClient(harness.url, otherSession);
    const companion = createCompanionClient(harness.url, currentCookie);
    const timeZone = "Etc/UTC";
    const lastNight = new Date();
    lastNight.setUTCHours(8, 0, 0, 0);
    lastNight.setUTCDate(lastNight.getUTCDate() - 1);

    const instant = (hoursBeforeWake: number) =>
      new Date(
        lastNight.getTime() - hoursBeforeWake * 60 * 60 * 1000
      ).toISOString();

    const watch = {
      id: "test.watch",
      name: "Synthetic watch",
      productType: "Watch",
    };

    const sample = (
      stage: AppleHealthSleepImport["samples"][number]["stage"],
      start: number,
      end: number
    ) => ({
      endsAt: instant(end),
      id: randomUUID(),
      recordedAt: null,
      source: watch,
      stage,
      startsAt: instant(start),
      timeZone,
    });

    const first = sample("in_bed", 9, 0);

    const samples = [
      first,
      sample("core", 8, 4),
      sample("deep", 5, 2),
      sample("awake", 2, 1),
      sample("rem", 1, 0),
      {
        ...sample("asleep", 6, 0),
        source: { ...watch, id: "test.phone", name: "Synthetic phone" },
      },
    ];

    expect(await sleep.sleep(timeZone, signal)).toEqual({
      state: "storage_required",
    });
    await assert.rejects(
      sleep.importSleep(
        { expectedSettingsRevision: 0, samples, timeZone },
        signal
      ),
      { code: "STORAGE_REQUIRED" }
    );
    await companion.submit(policy(true, 0));
    const input = { expectedSettingsRevision: 1, samples, timeZone };
    const imported = await sleep.importSleep(input, signal);
    assert.equal(imported.state, "ready");
    expect(imported.night).toEqual({
      asleepSeconds: 7 * 3600,
      date: lastNight.toISOString().slice(0, 10),
      inBedSeconds: 9 * 3600,
      source: watch,
      timeZone,
    });
    expect(await sleep.importSleep(input, signal)).toEqual(imported);
    expect(await sleep.sleep(timeZone, signal)).toEqual(imported);

    const stored = await harness.sql(
      `SELECT payload->>'startsAt' || ':' || (payload->>'endsAt') FROM apple_health_sleep WHERE sample_id = '${first.id}'`
    );

    expect(stored).toBe(`${first.startsAt}:${first.endsAt}`);
    expect(await harness.sql("SELECT count(*) FROM apple_health_sleep")).toBe(
      String(samples.length)
    );
    await createCompanionClient(harness.url, otherSession).submit(
      policy(true, 0)
    );
    expect(await otherSleep.sleep(timeZone, signal)).toEqual({
      lastImportedAt: null,
      night: null,
      settingsRevision: 1,
      state: "ready",
    });

    const anonymous = await fetch(
      `${harness.url}/api/companion/apple-health/sleep/${encodeURIComponent(timeZone)}`
    );

    expect(anonymous.status).toBe(401);
    await companion.submit(policy(false, 1));
    expect(await sleep.sleep(timeZone, signal)).toEqual({
      state: "storage_required",
    });
    await assert.rejects(sleep.importSleep(input, signal), {
      code: "REVISION_CONFLICT",
    });
  } finally {
    await harness.close();
  }
});

test("movement and workouts keep provider identity, day assignment, and missing metrics across replay", async () => {
  const harness = await startHarness({ localAppleHealthImports: true });

  try {
    const ownerCookie = await register(harness, "Synthetic movement");
    const currentCookie = () => Promise.resolve(ownerCookie);
    const { signal } = new AbortController();
    const health = createAppleHealthClient(harness.url, currentCookie);
    const companion = createCompanionClient(harness.url, currentCookie);

    const date = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const day = { date, timeZone: "Europe/Helsinki" };

    const sample = (
      productType: "Phone" | "Watch",
      hour: string,
      value: number
    ) =>
      ({
        endsAt: `${date}T10:00:00Z`,
        id: randomUUID(),
        kind: "steps",
        recordedAt: null,
        source: { id: `test.${productType}`, name: productType, productType },
        startsAt: `${date}T${hour}:00:00Z`,
        timeZone: day.timeZone,
        unit: "count",
        value,
      }) satisfies AppleHealthMovementImport["samples"][number];

    await companion.submit(policy(true, 0));

    const empty = await health.movement(day, signal);
    assert.equal(empty.state, "ready");
    expect(empty.steps).toBeNull();
    expect(empty.lastImportedAt).toBeNull();

    const input = {
      ...day,
      expectedSettingsRevision: 1,
      samples: [sample("Phone", "08", 200), sample("Watch", "09", 120)],
    };

    for (const _attempt of [1, 2]) {
      const imported = await health.importMovement(input, signal);

      assert.equal(imported.state, "ready");
      assert.ok(imported.lastImportedAt);
      expect(imported.steps?.value).toBe(220);
      expect(imported.activeEnergy).toBeNull();
      expect(imported.incomplete).toBe(false);
      expect(await health.movement(day, signal)).toEqual(imported);
    }

    expect(
      await harness.sql("SELECT count(*) FROM apple_health_movement")
    ).toBe("2");

    const nextDate = new Date(
      Date.parse(`${date}T00:00:00Z`) + 24 * 60 * 60 * 1000
    )
      .toISOString()
      .slice(0, 10);

    const workout = {
      activity: "other",
      distanceMeters: null,
      endsAt: `${nextDate}T00:10:00Z`,
      energyKcal: null,
      id: randomUUID(),
      originalType: 900,
      recordedAt: null,
      source: {
        id: "test.watch",
        name: "Synthetic workout source",
        productType: "Watch",
      },
      startsAt: `${date}T23:30:00Z`,
      timeZone: "Etc/UTC",
    } satisfies AppleHealthWorkoutImport["samples"][number];

    const workoutInput = {
      date,
      expectedSettingsRevision: 1,
      samples: [workout],
      timeZone: "Etc/UTC",
    };

    for (const _attempt of [1, 2]) {
      const imported = await health.importWorkouts(workoutInput, signal);

      assert.equal(imported.state, "ready");
      expect(imported.workouts).toEqual([workout]);
      expect(imported.steps?.value).toBe(220);
      expect(imported.activeEnergy).toBeNull();
    }

    const following = await health.movement(
      { date: nextDate, timeZone: "Etc/UTC" },
      signal
    );

    assert.equal(following.state, "ready");
    expect(following.workouts).toEqual([]);
    expect(await harness.sql("SELECT count(*) FROM apple_health_workout")).toBe(
      "1"
    );
  } finally {
    await harness.close();
  }
});
