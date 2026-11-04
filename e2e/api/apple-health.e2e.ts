import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { startHarness } from "@e2e/api/harness";
import { healthStoragePurpose } from "@gloups/contracts";
import type { AppleHealthBatch, CompanionCommand } from "@gloups/contracts";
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

const connectionFixture = async (
  client: ReturnType<typeof createAppleHealthClient>,
  signal: AbortSignal
) => {
  const deviceId = randomUUID();

  const connected = await client.changeConnection(
    {
      deviceId,
      expectedGeneration: null,
      expectedSettingsRevision: 1,
      kind: "connect",
    },
    signal
  );

  assert.equal(connected.state, "available");
  assert.equal(connected.connection?.phase, "active");

  return {
    deviceId,
    expectedRevision: 0,
    expectedSettingsRevision: 1,
    generation: connected.connection.generation,
    removed: [],
    replaceSince: null,
  };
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
      stage: Extract<
        AppleHealthBatch,
        { stream: "sleep" }
      >["added"][number]["stage"],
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
      sleep.changeConnection(
        {
          deviceId: randomUUID(),
          expectedGeneration: null,
          expectedSettingsRevision: 0,
          kind: "connect",
        },
        signal
      ),
      { code: "STORAGE_REQUIRED" }
    );
    await companion.submit(policy(true, 0));

    const connection = await connectionFixture(sleep, signal);

    const input = {
      ...connection,
      added: samples,
      anchor: "sleep-page",
      stream: "sleep",
    } satisfies AppleHealthBatch;

    await sleep.sync(input, signal);
    const imported = await sleep.sleep(timeZone, signal);

    assert.equal(imported.state, "ready");
    expect(imported.night).toEqual({
      asleepSeconds: 7 * 3600,
      date: lastNight.toISOString().slice(0, 10),
      inBedSeconds: 9 * 3600,
      source: watch,
      timeZone,
    });
    await assert.rejects(sleep.sync(input, signal), {
      code: "REVISION_CONFLICT",
    });
    expect(await sleep.sleep(timeZone, signal)).toEqual(imported);

    expect(await sleep.status(signal)).toEqual({
      ...(await sleep.connection(signal)),
      lastImportedAt: imported.lastImportedAt,
    });

    const stale = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    await harness.sql(
      `UPDATE apple_health_imports SET imported_at = '${stale}' WHERE stream = 'sleep'`
    );

    const emptySteps = await sleep.sync(
      { ...connection, added: [], anchor: "empty-steps", stream: "steps" },
      signal
    );

    assert.equal(emptySteps.state, "available");
    assert.equal(emptySteps.connection?.phase, "active");

    const stepsCursor = emptySteps.connection.cursors.find(
      (cursor) => cursor.stream === "steps"
    );

    expect(stepsCursor?.anchor).toBe("empty-steps");
    assert.ok(Date.parse(stepsCursor?.importedAt ?? "") > Date.parse(stale));
    expect(await sleep.status(signal)).toEqual({
      ...emptySteps,
      lastImportedAt: stale,
    });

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
      sourceRevision: null,
      state: "ready",
    });

    expect(await otherSleep.status(signal)).toEqual({
      connection: null,
      lastImportedAt: null,
      settingsRevision: 1,
      state: "available",
      storageGranted: true,
    });

    const anonymous = await fetch(
      `${harness.url}/api/companion/apple-health/sleep/${encodeURIComponent(timeZone)}`
    );

    expect(anonymous.status).toBe(401);
    expect(
      (await fetch(`${harness.url}/api/companion/apple-health/status`)).status
    ).toBe(401);
    await companion.submit(policy(false, 1));
    expect(await sleep.status(signal)).toEqual({
      ...emptySteps,
      connection: { ...emptySteps.connection, cursors: [] },
      lastImportedAt: null,
      settingsRevision: 2,
      storageGranted: false,
    });
    expect(await sleep.sleep(timeZone, signal)).toEqual({
      state: "storage_required",
    });
    await assert.rejects(sleep.sync(input, signal), {
      code: "REVISION_CONFLICT",
    });
  } finally {
    await harness.close();
  }
});

test("movement and workouts preserve measurements and ownership across replay and reconnect", async () => {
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
      }) satisfies Extract<
        AppleHealthBatch,
        { stream: "steps" | "exercise" | "active_energy" }
      >["added"][number];

    await companion.submit(policy(true, 0));

    const empty = await health.movement(day, signal);
    assert.equal(empty.state, "ready");
    expect(empty.steps).toBeNull();
    expect(empty.lastImportedAt).toBeNull();

    const connection = await connectionFixture(health, signal);

    const input = {
      ...connection,
      added: [sample("Phone", "08", 200), sample("Watch", "09", 120)],
      anchor: "steps-page",
      stream: "steps",
    } satisfies AppleHealthBatch;

    await health.sync(input, signal);
    await assert.rejects(health.sync(input, signal), {
      code: "REVISION_CONFLICT",
    });
    const imported = await health.movement(day, signal);
    assert.equal(imported.state, "ready");
    assert.ok(imported.lastImportedAt);
    expect(imported.steps?.value).toBe(220);
    expect(imported.activeEnergy).toBeNull();
    expect(imported.incomplete).toBe(false);

    await health.sync(
      { ...input, added: [], anchor: "empty-steps", expectedRevision: 1 },
      signal
    );
    const afterEmpty = await health.movement(day, signal);
    assert.equal(afterEmpty.state, "ready");
    expect(afterEmpty.lastImportedAt).toBe(imported.lastImportedAt);

    expect(
      await harness.sql(
        "SELECT count(*) || ':' || count(imported_at) FROM apple_health_movement"
      )
    ).toBe("2:2");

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
    } satisfies Extract<
      AppleHealthBatch,
      { stream: "workout" }
    >["added"][number];

    const measuredWorkout = {
      ...workout,
      activity: "running",
      distanceMeters: 4200,
      endsAt: `${date}T23:00:00Z`,
      energyKcal: 60,
      id: randomUUID(),
      originalType: 37,
      startsAt: `${date}T22:30:00Z`,
    } satisfies Extract<
      AppleHealthBatch,
      { stream: "workout" }
    >["added"][number];

    await health.sync(
      {
        ...connection,
        added: [
          {
            endsAt: measuredWorkout.endsAt,
            id: randomUUID(),
            kind: "active_energy",
            recordedAt: null,
            source: measuredWorkout.source,
            startsAt: measuredWorkout.startsAt,
            timeZone: measuredWorkout.timeZone,
            unit: "kcal",
            value: 25,
          },
        ],
        anchor: "energy-page",
        stream: "active_energy",
      },
      signal
    );

    const workoutInput = {
      ...connection,
      added: [workout, measuredWorkout],
      anchor: "workout-page",
      stream: "workout",
    } satisfies AppleHealthBatch;

    await health.sync(workoutInput, signal);
    await assert.rejects(health.sync(workoutInput, signal), {
      code: "REVISION_CONFLICT",
    });

    const withWorkout = await health.movement(
      { date, timeZone: "Etc/UTC" },
      signal
    );

    assert.equal(withWorkout.state, "ready");
    expect(withWorkout.workouts).toEqual([workout, measuredWorkout]);
    expect(
      await harness.sql(
        "SELECT count(*) || ':' || count(imported_at) FROM apple_health_workout"
      )
    ).toBe("2:2");
    expect(withWorkout.steps?.value).toBe(220);
    expect(withWorkout.activeEnergy?.value).toBe(25);

    const replaceSince = `${date}T08:00:00Z`;
    const [keptStep] = input.added;
    assert.ok(keptStep);

    const replacement = {
      ...input,
      added: [keptStep],
      anchor: "replace-steps",
      expectedRevision: 2,
      replaceSince,
    } satisfies AppleHealthBatch;

    const beforeReplacement = await health.connection(signal);
    await assert.rejects(
      health.sync({ ...replacement, stream: "exercise" }, signal),
      {
        code: "INVALID_REQUEST",
      }
    );
    await assert.rejects(health.sync({ ...replacement, added: [] }, signal), {
      code: "INVALID_REQUEST",
    });
    await assert.rejects(
      health.sync({ ...replacement, removed: [keptStep.id] }, signal),
      { code: "INVALID_REQUEST" }
    );
    expect(await health.connection(signal)).toEqual(beforeReplacement);
    await health.sync(replacement, signal);

    const reconciled = await health.movement(
      { date, timeZone: "Etc/UTC" },
      signal
    );

    assert.equal(reconciled.state, "ready");
    expect(reconciled.steps?.value).toBe(200);
    expect(reconciled.activeEnergy?.value).toBe(25);
    expect(reconciled.workouts).toEqual(withWorkout.workouts);

    const beforeCollision = await health.status(signal);
    await health.sync(
      {
        ...connection,
        added: [{ ...keptStep, kind: "active_energy", unit: "kcal" }],
        anchor: "colliding-energy-id",
        expectedRevision: 1,
        stream: "active_energy",
      },
      signal
    );

    const afterCollision = await health.status(signal);
    assert.equal(beforeCollision.state, "available");
    assert.equal(afterCollision.state, "available");
    expect(afterCollision.lastImportedAt).toBe(beforeCollision.lastImportedAt);

    await health.sync(
      {
        ...workoutInput,
        added: [],
        anchor: "empty-workouts",
        expectedRevision: 1,
      },
      signal
    );

    const afterEmptyWorkout = await health.movement(
      { date, timeZone: "Etc/UTC" },
      signal
    );

    assert.equal(afterEmptyWorkout.state, "ready");
    expect(afterEmptyWorkout.workoutsImportedAt).toBe(
      withWorkout.workoutsImportedAt
    );

    const following = await health.movement(
      { date: nextDate, timeZone: "Etc/UTC" },
      signal
    );

    assert.equal(following.state, "ready");
    expect(following.workouts).toEqual([]);

    const beforeReconnect = await health.status(signal);
    assert.equal(beforeReconnect.state, "available");
    assert.ok(beforeReconnect.lastImportedAt);

    const reconnected = await health.changeConnection(
      {
        deviceId: randomUUID(),
        expectedGeneration: connection.generation,
        expectedSettingsRevision: 1,
        kind: "connect",
      },
      signal
    );

    assert.equal(reconnected.state, "available");
    assert.equal(reconnected.connection?.phase, "active");
    const { deviceId, generation } = reconnected.connection;
    expect(reconnected.connection.cursors).toEqual([]);
    expect(await health.status(signal)).toEqual({
      ...reconnected,
      lastImportedAt: beforeReconnect.lastImportedAt,
    });

    await health.sync({ ...input, deviceId, generation }, signal);
    await health.sync({ ...workoutInput, deviceId, generation }, signal);

    const replayed = await health.movement(
      { date, timeZone: "Etc/UTC" },
      signal
    );

    assert.equal(replayed.state, "ready");
    expect(replayed.steps?.value).toBe(220);
    expect(replayed.workouts).toEqual([workout, measuredWorkout]);

    const otherCookie = await register(harness, "Synthetic workout isolation");
    const readOtherCookie = () => Promise.resolve(otherCookie);
    const other = createAppleHealthClient(harness.url, readOtherCookie);
    await createCompanionClient(harness.url, readOtherCookie).submit(
      policy(true, 0)
    );

    await assert.rejects(
      other.sync({ ...workoutInput, deviceId, generation }, signal),
      { code: "REVISION_CONFLICT" }
    );

    const isolated = await other.movement(
      { date, timeZone: "Etc/UTC" },
      signal
    );

    assert.equal(isolated.state, "ready");
    expect(isolated.steps).toBeNull();
    expect(isolated.workouts).toEqual([]);
  } finally {
    await harness.close();
  }
});

test("Apple Health cursor commits with changes and retired connections cannot restore records", async () => {
  const harness = await startHarness({ localAppleHealthImports: true });

  try {
    const cookie = await register(harness, "Synthetic reconciliation");
    const readCookie = () => Promise.resolve(cookie);
    const { signal } = new AbortController();
    const health = createAppleHealthClient(harness.url, readCookie);
    const companion = createCompanionClient(harness.url, readCookie);

    const date = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const timeZone = "Etc/UTC";
    const deviceId = randomUUID();

    await companion.submit(policy(true, 0));
    await companion.submit({
      calendarDate: date,
      energy: 3,
      expectedDayRevision: 0,
      expectedSettingsRevision: 1,
      kind: "create_check_in",
      mood: 3,
      observedAt: `${date}T08:00:00Z`,
      requestId: randomUUID(),
      timeZone,
    });

    const connected = await health.changeConnection(
      {
        deviceId,
        expectedGeneration: null,
        expectedSettingsRevision: 1,
        kind: "connect",
      },
      signal
    );

    assert.equal(connected.state, "available");
    assert.equal(connected.connection?.phase, "active");
    const { generation } = connected.connection;

    const sample = {
      endsAt: `${date}T08:00:00Z`,
      id: randomUUID(),
      recordedAt: null,
      source: {
        id: "test.watch",
        name: "Synthetic watch",
        productType: "Watch",
      },
      stage: "asleep",
      startsAt: `${date}T00:00:00Z`,
      timeZone,
    } satisfies Extract<AppleHealthBatch, { stream: "sleep" }>["added"][number];

    const batch = {
      added: [sample],
      anchor: "anchor-one",
      deviceId,
      expectedRevision: 0,
      expectedSettingsRevision: 1,
      generation,
      removed: [],
      replaceSince: null,
      stream: "sleep",
    } satisfies AppleHealthBatch;

    const initial = await health.sync(batch, signal);
    const initialStatus = await health.status(signal);
    await assert.rejects(health.sync(batch, signal), {
      code: "REVISION_CONFLICT",
    });

    const correction = {
      ...batch,
      added: [{ ...sample, startsAt: `${date}T01:00:00Z` }],
      anchor: "anchor-two",
      expectedRevision: 1,
    };

    await harness.sql(
      "CREATE FUNCTION reject_test_cursor() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic cursor failure'; END $$; CREATE TRIGGER reject_test_cursor BEFORE UPDATE ON apple_health_connection FOR EACH ROW EXECUTE FUNCTION reject_test_cursor()"
    );
    await assert.rejects(health.sync(correction, signal), {
      code: "SERVICE_UNAVAILABLE",
    });
    expect(await health.connection(signal)).toEqual(initial);
    expect(await health.status(signal)).toEqual(initialStatus);
    const unmodified = await health.sleep(timeZone, signal);
    assert.equal(unmodified.state, "ready");
    expect(unmodified.night?.asleepSeconds).toBe(8 * 3600);
    await harness.sql(
      "DROP TRIGGER reject_test_cursor ON apple_health_connection; DROP FUNCTION reject_test_cursor()"
    );

    await health.sync(correction, signal);
    const corrected = await health.sleep(timeZone, signal);
    assert.equal(corrected.state, "ready");
    expect(corrected.night?.asleepSeconds).toBe(7 * 3600);
    expect(corrected.sourceRevision).not.toBe(unmodified.sourceRevision);

    const deletion = {
      ...batch,
      added: [],
      anchor: "anchor-three",
      expectedRevision: 2,
      removed: [sample.id],
    };

    const beforeDeletion = await health.status(signal);
    assert.equal(beforeDeletion.state, "available");
    const deleteCursor = await health.sync(deletion, signal);
    expect(await health.status(signal)).toEqual({
      ...deleteCursor,
      lastImportedAt: beforeDeletion.lastImportedAt,
    });
    const deleted = await health.sleep(timeZone, signal);
    assert.equal(deleted.state, "ready");
    expect(deleted.night).toBeNull();

    await health.sync(
      {
        ...batch,
        added: [sample, { ...sample, id: randomUUID() }],
        anchor: "before-cursor-recovery",
        expectedRevision: 3,
      },
      signal
    );
    await health.sync(
      {
        ...batch,
        added: [sample],
        anchor: "recovered-cursor",
        expectedRevision: 4,
        replaceSince: `${date}T00:00:00Z`,
      },
      signal
    );
    expect(await harness.sql("SELECT count(*) FROM apple_health_sleep")).toBe(
      "1"
    );

    const paused = await health.changeConnection(
      { expectedGeneration: generation, kind: "pause" },
      signal
    );

    assert.equal(paused.state, "available");
    assert.equal(paused.connection?.phase, "paused");

    const retained = await health.sleep(timeZone, signal);
    assert.equal(retained.state, "ready");
    expect(retained.night?.asleepSeconds).toBe(8 * 3600);
    await assert.rejects(
      health.sync({ ...batch, expectedRevision: 5 }, signal),
      { code: "REVISION_CONFLICT" }
    );

    const removed = await health.changeConnection(
      {
        expectedGeneration: paused.connection.generation,
        kind: "remove",
      },
      signal
    );

    assert.equal(removed.state, "available");
    assert.equal(removed.connection?.phase, "disconnected");
    await assert.rejects(
      health.sync({ ...batch, expectedRevision: 3 }, signal),
      { code: "REVISION_CONFLICT" }
    );
    expect(await harness.sql("SELECT count(*) FROM apple_health_sleep")).toBe(
      "0"
    );
    expect(await health.status(signal)).toEqual({
      ...removed,
      lastImportedAt: null,
    });
    expect((await companion.day(date)).day.state).toBe("recorded");
    expect(harness.diagnostics()).not.toContain("recovered-cursor");
    expect(harness.diagnostics()).not.toContain("test.watch");
    expect(harness.diagnostics()).not.toContain(deviceId);
  } finally {
    await harness.close();
  }
});

test("a daily snapshot composes the admitted account's dated records and tracks cross-midnight corrections", async () => {
  const harness = await startHarness({ localAppleHealthImports: true });

  try {
    const ownerCookie = await register(harness, "Synthetic daily context");
    const owner = () => Promise.resolve(ownerCookie);
    const companion = createCompanionClient(harness.url, owner);
    const apple = createAppleHealthClient(harness.url, owner);
    const { signal } = new AbortController();
    const instant = new Date();
    instant.setUTCDate(instant.getUTCDate() - 2);
    const date = instant.toISOString().slice(0, 10);
    instant.setUTCDate(instant.getUTCDate() + 1);
    const nextDate = instant.toISOString().slice(0, 10);
    const timeZone = "Etc/UTC";
    const selection = { date, timeZone };
    const nextSelection = { date: nextDate, timeZone };

    await assert.rejects(companion.daily(selection), { code: "AUTH_REQUIRED" });
    expect(await harness.sql("SELECT count(*) FROM gloups_account")).toBe("0");

    await companion.submit(policy(true, 0));
    const connection = await connectionFixture(apple, signal);
    expect(await companion.sharing()).toEqual({ state: "unavailable" });

    const watch = {
      id: "fixture.watch",
      name: "Synthetic watch",
      productType: "Watch",
    };

    const phone = {
      id: "fixture.phone",
      name: "Synthetic phone",
      productType: "Phone",
    };

    const observation = {
      id: randomUUID(),
      recordedAt: null,
      source: watch,
      timeZone,
    };

    const sleep = {
      ...observation,
      endsAt: `${date}T08:00:00Z`,
      stage: "asleep",
      startsAt: `${date}T01:00:00Z`,
    } as const;

    await apple.sync(
      { ...connection, added: [sleep], anchor: "daily-sleep", stream: "sleep" },
      signal
    );

    const phoneSteps = {
      ...observation,
      endsAt: `${nextDate}T00:30:00Z`,
      id: randomUUID(),
      kind: "steps",
      source: phone,
      startsAt: `${date}T23:30:00Z`,
      unit: "count",
      value: 60,
    } as const;

    const watchSteps = {
      ...phoneSteps,
      endsAt: `${nextDate}T00:15:00Z`,
      id: randomUUID(),
      source: watch,
      startsAt: `${date}T23:45:00Z`,
    };

    await apple.sync(
      {
        ...connection,
        added: [phoneSteps, watchSteps],
        anchor: "daily-steps",
        stream: "steps",
      },
      signal
    );

    const workout = {
      ...observation,
      activity: "running",
      distanceMeters: null,
      endsAt: `${date}T17:30:00Z`,
      energyKcal: null,
      id: randomUUID(),
      originalType: 37,
      startsAt: `${date}T17:00:00Z`,
    } as const;

    await apple.sync(
      {
        ...connection,
        added: [workout],
        anchor: "daily-workout",
        stream: "workout",
      },
      signal
    );

    const exercise = {
      ...observation,
      endsAt: workout.endsAt,
      id: randomUUID(),
      kind: "exercise",
      startsAt: workout.startsAt,
      unit: "minutes",
      value: 0,
    } as const;

    await apple.sync(
      {
        ...connection,
        added: [exercise],
        anchor: "daily-exercise",
        stream: "exercise",
      },
      signal
    );

    await companion.submit({
      calendarDate: date,
      energy: 4,
      expectedDayRevision: 0,
      expectedSettingsRevision: 1,
      kind: "create_check_in",
      mood: 3,
      observedAt: `${date}T17:00:00Z`,
      requestId: randomUUID(),
      timeZone,
    });
    await companion.submit({
      calendarDate: date,
      consumedAt: `${date}T17:00:00Z`,
      details: null,
      expectedSettingsRevision: 1,
      kind: "create_meal",
      name: "Synthetic daily meal",
      requestId: randomUUID(),
      timeZone,
    });

    const context = await companion.daily(selection);
    const next = await companion.daily(nextSelection);
    assert.equal(context.state, "ready");
    assert.equal(context.health.state, "available");
    assert.equal(next.state, "ready");
    assert.equal(next.health.state, "available");
    const existingDay = await companion.day(date);
    const existingMeals = await companion.meals(date);
    const existingSleep = await apple.sleep(timeZone, signal);
    const existingMovement = await apple.movement(selection, signal);
    assert.equal(existingSleep.state, "ready");
    assert.equal(existingMovement.state, "ready");
    expect(context.checkIn).toEqual(existingDay.day);
    expect(context.mealDay).toEqual(existingMeals.mealDay);
    expect(context.health.sleep.night).toEqual(existingSleep.night);
    expect(context.health.movement.steps.value).toBe(
      existingMovement.steps?.value ?? null
    );
    expect(context.health.movement.steps.value).toBe(45);
    expect(next.health.movement.steps.value).toBe(45);
    expect(context.health.movement.exercise.value).toBe(0);
    expect(context.health.movement.activeEnergy.coverage).toBe("missing");
    expect(
      context.health.movement.steps.evidence.map(({ conflict }) => conflict)
    ).toEqual([true, true]);
    expect(
      context.health.movement.steps.evidence.map(
        ({ creditedMilliseconds }) => creditedMilliseconds
      )
    ).toEqual([900_000, 900_000]);
    expect(context.health.workouts.records.map(({ sample }) => sample)).toEqual(
      existingMovement.workouts
    );
    const [workoutRecord] = context.health.workouts.records;
    assert.ok(workoutRecord?.importedAt);
    expect((await companion.daily(selection)).revision).toBe(context.revision);

    await apple.sync(
      {
        ...connection,
        added: [],
        anchor: "daily-step-correction",
        expectedRevision: 1,
        removed: [watchSteps.id],
        stream: "steps",
      },
      signal
    );
    const corrected = await companion.daily(selection);
    const correctedNext = await companion.daily(nextSelection);
    assert.equal(corrected.state, "ready");
    assert.equal(corrected.health.state, "available");
    assert.equal(correctedNext.state, "ready");
    assert.equal(correctedNext.health.state, "available");
    expect(corrected.health.movement.steps.value).toBe(30);
    expect(correctedNext.health.movement.steps.value).toBe(30);
    assert.notEqual(corrected.revision, context.revision);
    assert.notEqual(correctedNext.revision, next.revision);

    const otherCookie = await register(
      harness,
      "Different synthetic daily account"
    );

    const other = createCompanionClient(harness.url, () =>
      Promise.resolve(otherCookie)
    );

    await other.submit(policy(true, 0));
    const isolated = await other.daily(selection);
    assert.equal(isolated.state, "ready");
    assert.equal(isolated.health.state, "available");
    expect(isolated.checkIn.state).toBe("empty");
    expect(isolated.mealDay.meals).toEqual([]);
    expect(isolated.health.sleep.night).toBeNull();
    expect(isolated.health.movement.steps.value).toBeNull();
    expect(isolated.health.workouts.records).toEqual([]);

    await companion.submit(policy(false, 1));
    const restricted = await companion.daily(selection);
    assert.equal(restricted.state, "storage_required");
    expect(restricted).not.toHaveProperty("mealDay");
    expect(restricted).not.toHaveProperty("health");
    assert.doesNotMatch(harness.diagnostics(), /Synthetic daily meal/u);
  } finally {
    await harness.close();
  }
});

test("recent days preserve missing values and recorded dates through corrections and travel", async () => {
  const harness = await startHarness({ localAppleHealthImports: true });

  try {
    const cookie = await register(harness, "Synthetic recent days");
    const currentCookie = () => Promise.resolve(cookie);
    const companion = createCompanionClient(harness.url, currentCookie);
    const appleHealth = createAppleHealthClient(harness.url, currentCookie);
    const { signal } = new AbortController();
    const now = new Date();

    const dateBeforeToday = (offset: number) => {
      const day = new Date(now);
      day.setUTCDate(day.getUTCDate() - offset);

      return day.toISOString().slice(0, 10);
    };

    const date = dateBeforeToday(2);
    const timeZone = "Etc/UTC";
    const observedAt = `${date}T02:00:00.000Z`;
    const period = { date: dateBeforeToday(1), period: 7, timeZone } as const;

    await assert.rejects(companion.history(period), { code: "AUTH_REQUIRED" });
    expect(await harness.sql("SELECT count(*) FROM gloups_account")).toBe("0");
    await companion.submit(policy(true, 0));
    const connection = await connectionFixture(appleHealth, signal);

    const observation = {
      endsAt: `${date}T03:00:00Z`,
      recordedAt: observedAt,
      source: {
        id: "history.watch",
        name: "Synthetic watch",
        productType: "Watch",
      },
      startsAt: observedAt,
      timeZone,
    };

    const stepId = randomUUID();

    await appleHealth.sync(
      {
        ...connection,
        added: [
          {
            ...observation,
            id: stepId,
            kind: "steps",
            unit: "count",
            value: 0,
          },
        ],
        anchor: "history-steps",
        stream: "steps",
      },
      signal
    );
    await appleHealth.sync(
      {
        ...connection,
        added: [{ ...observation, id: randomUUID(), stage: "asleep" }],
        anchor: "history-sleep",
        stream: "sleep",
      },
      signal
    );
    await harness.sql(
      "UPDATE apple_health_movement SET imported_at = now() - interval '2 days'"
    );

    await companion.submit({
      calendarDate: date,
      energy: 4,
      expectedDayRevision: 0,
      expectedSettingsRevision: 1,
      kind: "create_check_in",
      mood: 3,
      observedAt,
      requestId: randomUUID(),
      timeZone,
    });
    await companion.submit({
      calendarDate: date,
      consumedAt: observedAt,
      details: null,
      expectedSettingsRevision: 1,
      kind: "create_meal",
      name: "Synthetic recent meal",
      requestId: randomUUID(),
      timeZone,
    });

    const history = await companion.history(period);
    assert.equal(history.state, "ready");
    expect(history.days.map((point) => point.date)).toEqual(
      Array.from({ length: 7 }, (_, offset) => dateBeforeToday(offset + 1))
    );
    const [missing, observed] = history.days;
    assert.ok(missing && observed);
    assert.equal(missing.health.state, "available");
    assert.equal(observed.health.state, "available");
    expect(missing.health.steps.value).toBeNull();
    expect(missing.health.steps.coverage).toBe("missing");
    expect(missing.checkIn).toBeNull();
    expect(observed.health.steps).toEqual({
      conflicting: false,
      coverage: "complete",
      freshness: "stale",
      value: 0,
    });
    expect(observed.health.asleepSeconds).toMatchObject({
      coverage: "partial",
      value: 3600,
    });
    expect(observed.checkIn).toEqual({ energy: 4, mood: 3 });
    expect(observed.mealCount).toBe(1);
    expect(observed.revision).toBe(
      (await companion.daily({ date, timeZone })).revision
    );

    const travelZone = "America/Los_Angeles";

    const travel = await companion.history({
      ...period,
      period: 14,
      timeZone: travelZone,
    });

    assert.equal(travel.state, "ready");
    expect(travel.days).toHaveLength(14);
    const [, sameDate, earlierDate] = travel.days;
    assert.ok(sameDate && earlierDate);
    assert.equal(sameDate.health.state, "available");
    assert.equal(earlierDate.health.state, "available");
    expect(sameDate.mealCount).toBe(1);
    expect(sameDate.checkIn).toEqual(observed.checkIn);
    expect(sameDate.health.asleepSeconds.value).toBe(3600);
    expect(sameDate.health.steps.value).toBeNull();
    expect(earlierDate.health.steps.value).toBe(0);
    const travelDay = await companion.daily({ date, timeZone: travelZone });
    assert.equal(travelDay.state, "ready");
    assert.equal(travelDay.checkIn.state, "recorded");
    expect(travelDay.revision).toBe(sameDate.revision);
    expect(travelDay.checkIn.checkIn).toMatchObject({ observedAt, timeZone });
    expect(travelDay.mealDay.meals).toMatchObject([
      { consumedAt: observedAt, timeZone },
    ]);

    await appleHealth.sync(
      {
        ...connection,
        added: [],
        anchor: "history-steps-deleted",
        expectedRevision: 1,
        removed: [stepId],
        stream: "steps",
      },
      signal
    );
    await companion.submit({
      calendarDate: date,
      expectedDayRevision: 1,
      kind: "delete_check_in",
      requestId: randomUUID(),
    });
    const corrected = await companion.history(period);
    assert.equal(corrected.state, "ready");
    const [, revised] = corrected.days;
    assert.ok(revised);
    assert.equal(revised.health.state, "available");
    expect(revised.health.steps).toMatchObject({
      coverage: "missing",
      value: null,
    });
    expect(revised.checkIn).toBeNull();
    expect(revised.mealCount).toBe(1);
    assert.notEqual(revised.revision, observed.revision);
    expect(revised.revision).toBe(
      (await companion.daily({ date, timeZone })).revision
    );

    await companion.submit(policy(false, 1));
    expect(await companion.history(period)).toEqual({
      ...period,
      state: "storage_required",
    });
  } finally {
    await harness.close();
  }
});

test("the synthetic context preview is permission-bound, bounded, and excludes private text", async () => {
  const harness = await startHarness({
    localAppleHealthImports: true,
    localSyntheticCompanion: true,
  });

  try {
    const cookie = await register(harness, "Synthetic preview");
    const owner = () => Promise.resolve(cookie);
    const companion = createCompanionClient(harness.url, owner);
    const health = createAppleHealthClient(harness.url, owner);
    const { signal } = new AbortController();
    const now = new Date();

    const dateBeforeToday = (offset: number) => {
      const day = new Date(now);
      day.setUTCDate(day.getUTCDate() - offset);

      return day.toISOString().slice(0, 10);
    };

    const date = dateBeforeToday(1);
    const timeZone = "Etc/UTC";
    const selection = { date, timeZone };
    const observedAt = `${date}T07:00:00Z`;
    await companion.submit(policy(true, 0));

    expect(await companion.previewContext(selection)).toEqual({
      ...selection,
      state: "permission_required",
    });
    const sharing = await companion.sharing();
    assert.equal(sharing.state, "undecided");

    const grant = {
      expectedGeneration: 0,
      granted: true,
      policyKey: sharing.policy.key,
      requestId: randomUUID(),
    };

    await companion.changeSharing(grant);
    await companion.submit({
      calendarDate: date,
      energy: 4,
      expectedDayRevision: 0,
      expectedSettingsRevision: 1,
      kind: "create_check_in",
      mood: 3,
      note: "Private synthetic note",
      observedAt,
      requestId: randomUUID(),
      timeZone,
    });
    await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        companion.submit({
          calendarDate: date,
          consumedAt: observedAt,
          details: "Private synthetic details",
          expectedSettingsRevision: 1,
          kind: "create_meal",
          name: `Private synthetic meal ${index + 1}`,
          requestId: randomUUID(),
          timeZone,
        })
      )
    );
    const connection = await connectionFixture(health, signal);

    const sample = {
      endsAt: `${date}T08:00:00Z`,
      id: randomUUID(),
      kind: "steps",
      recordedAt: observedAt,
      source: {
        id: "preview.watch",
        name: "Synthetic watch",
        productType: "Watch",
      },
      startsAt: observedAt,
      timeZone,
      unit: "count",
      value: 0,
    } as const;

    await health.sync(
      {
        ...connection,
        added: [
          sample,
          {
            ...sample,
            id: randomUUID(),
            source: {
              id: "preview.phone",
              name: "Synthetic phone",
              productType: "Phone",
            },
            value: 123,
          },
        ],
        anchor: "preview-steps",
        stream: "steps",
      },
      signal
    );
    const preview = await companion.previewContext(selection);
    assert.equal(preview.state, "ready");
    expect(preview.permissionGeneration).toBe(1);
    expect(preview.days.map((day) => day.date)).toEqual([
      date,
      dateBeforeToday(2),
      dateBeforeToday(3),
    ]);
    const [selected, empty] = preview.days;
    assert.ok(selected && empty);
    expect(selected.facts.find(({ kind }) => kind === "meals")).toMatchObject({
      basis: "derived",
      truncated: true,
      unit: "count",
      value: 6,
    });
    expect(
      selected.facts.find(({ kind }) => kind === "meals")?.sources
    ).toHaveLength(4);
    expect(selected.facts.find(({ kind }) => kind === "energy")).toMatchObject({
      basis: "observation",
      unit: "rating_out_of_five",
      value: 4,
    });
    const steps = selected.facts.find(({ kind }) => kind === "steps");
    expect(steps).toMatchObject({
      basis: "derived",
      conflicting: true,
      unit: "steps",
      value: 0,
    });
    expect(steps?.sources).toMatchObject([
      {
        measurement: { unit: "steps", value: 0 },
        reference: `${date}:steps:1`,
        source: "Synthetic watch",
      },
    ]);
    expect(empty.facts.find(({ kind }) => kind === "steps")).toMatchObject({
      coverage: "missing",
      value: null,
    });
    assert.doesNotMatch(
      JSON.stringify(preview),
      /Private synthetic|preview\.watch/u
    );
    assert.ok(!JSON.stringify(preview).includes(sample.id));
    expect(await companion.previewContext(selection)).toEqual(preview);

    const otherCookie = await register(harness, "Other synthetic preview");

    const other = createCompanionClient(harness.url, () =>
      Promise.resolve(otherCookie)
    );

    await other.submit(policy(true, 0));
    await other.changeSharing(grant);
    const isolated = await other.previewContext(selection);
    assert.equal(isolated.state, "ready");
    expect(
      isolated.days[0]?.facts.find(({ kind }) => kind === "meals")?.value
    ).toBeNull();
    expect(
      isolated.days[0]?.facts.find(({ kind }) => kind === "steps")?.value
    ).toBeNull();

    await companion.submit({
      calendarDate: date,
      expectedDayRevision: 1,
      kind: "delete_check_in",
      requestId: randomUUID(),
    });
    const corrected = await companion.previewContext(selection);
    assert.equal(corrected.state, "ready");
    assert.notEqual(corrected.revision, preview.revision);
    expect(
      corrected.days[0]?.facts.find(({ kind }) => kind === "energy")?.value
    ).toBeNull();
    await companion.changeSharing({
      ...grant,
      expectedGeneration: 1,
      granted: false,
      requestId: randomUUID(),
    });
    expect(await companion.previewContext(selection)).toEqual({
      ...selection,
      state: "permission_required",
    });
    await companion.changeSharing({
      ...grant,
      expectedGeneration: 2,
      requestId: randomUUID(),
    });
    const renewed = await companion.previewContext(selection);
    assert.equal(renewed.state, "ready");
    expect(renewed.permissionGeneration).toBe(3);
    assert.notEqual(renewed.revision, corrected.revision);
    await companion.submit(policy(false, 1));
    expect(await companion.previewContext(selection)).toEqual({
      ...selection,
      state: "storage_required",
    });
  } finally {
    await harness.close();
  }
});
