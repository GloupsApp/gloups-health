import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { startHarness, waitFor } from "@e2e/api/harness";
import {
  apiErrorSchema,
  checkInCommandResultSchema,
  healthStoragePurpose,
} from "@gloups/contracts";
import type { CompanionCommand } from "@gloups/contracts";
import {
  createAccountClient,
  createCompanionClient,
} from "@gloups/contracts/client";
import { afterAll, beforeAll, describe, expect, test } from "e2e";

type Harness = Awaited<ReturnType<typeof startHarness>>;

type EditCommand = Extract<CompanionCommand, { kind: "edit_check_in" }>;

type DeleteCommand = Extract<CompanionCommand, { kind: "delete_check_in" }>;

type CreateCommand = Extract<CompanionCommand, { kind: "create_check_in" }>;

const cookieFrom = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

const createCommand = (date = "2026-10-30", revision = 1): CreateCommand => ({
  calendarDate: date,
  energy: 2,
  expectedDayRevision: 0,
  expectedSettingsRevision: revision,
  kind: "create_check_in",
  mood: 4,
  observedAt: `${date}T18:15:00Z`,
  requestId: randomUUID(),
  timeZone: "Europe/Helsinki",
});

const editCommand = (
  calendarDate: string,
  expectedDayRevision: number,
  expectedSettingsRevision = 3
): EditCommand => ({
  calendarDate,
  energy: 4,
  expectedDayRevision,
  expectedSettingsRevision,
  kind: "edit_check_in",
  mood: 2,
  requestId: randomUUID(),
});

const deleteCommand = (
  calendarDate: string,
  expectedDayRevision: number
): DeleteCommand => ({
  calendarDate,
  expectedDayRevision,
  kind: "delete_check_in",
  requestId: randomUUID(),
});

const policy = (granted: boolean, revision: number): CompanionCommand => ({
  expectedSettingsRevision: revision,
  focus: null,
  kind: "settings",
  requestId: randomUUID(),
  storage: { granted, wordingVersion: healthStoragePurpose.wordingVersion },
});

describe("persistent admitted daily check-in", { serial: true }, () => {
  let harness: Harness | undefined;
  let aliceCookie = "";
  let bobCookie = "";
  let accountId = "";
  let firstEdit: EditCommand | undefined;
  let firstRemoval: DeleteCommand | undefined;

  const original: CreateCommand = {
    ...createCommand(),
    observedAt: "2026-10-30T20:15:00+02:00",
  };

  const password = `Synthetic-${randomUUID()}`;

  const alice = {
    email: `${randomUUID()}@example.test`,
    name: "Synthetic check-in Alice",
    password,
  };

  const bob = {
    email: `${randomUUID()}@example.test`,
    name: "Synthetic check-in Bob",
    password,
  };

  const fixture = () => {
    assert.ok(harness);

    return harness;
  };

  const auth = (path: string, input: typeof alice) =>
    fetch(`${fixture().url}/api/auth/${path}`, {
      body: JSON.stringify(input),
      headers: { "content-type": "application/json", origin: fixture().url },
      method: "POST",
    });

  const register = async (input: typeof alice) => {
    expect((await auth("sign-up/email", input)).status).toBe(200);

    const message = fixture().sink.messages.find(
      (item) => item.recipient === input.email && item.kind === "verification"
    );

    assert.ok(message);
    expect((await fetch(message.url, { redirect: "manual" })).status).toBe(302);
    const response = await auth("sign-in/email", input);
    expect(response.status).toBe(200);

    return cookieFrom(response);
  };

  const client = () =>
    createCompanionClient(fixture().url, () => Promise.resolve(aliceCookie));

  const otherClient = () =>
    createCompanionClient(fixture().url, () => Promise.resolve(bobCookie));

  const lostResponseClient = () =>
    createCompanionClient(fixture().url, () => Promise.resolve(aliceCookie), {
      fetch: async (input, init) => {
        await fetch(input, init);
        throw new TypeError("Synthetic response lost after API completion");
      },
    });

  const raw = (body: string, cookie = aliceCookie) =>
    fetch(`${fixture().url}/api/companion/commands`, {
      body,
      headers: { "content-type": "application/json", cookie },
      method: "POST",
    });

  beforeAll(async () => {
    harness = await startHarness();
    aliceCookie = await register(alice);
    bobCookie = await register(bob);
    accountId = (
      await createAccountClient(fixture().url, () =>
        Promise.resolve(aliceCookie)
      ).current()
    ).account.id;
  });
  afterAll(async () => {
    await harness?.close();
  });

  test("day migration preserves existing account, settings and receipt rows", async () => {
    const database = "check_in_upgrade";

    const apply = async (file: string) =>
      fixture().sql(
        await readFile(
          new URL(`../../apps/api/drizzle/${file}`, import.meta.url),
          "utf-8"
        ),
        database
      );

    await fixture().sql(`CREATE DATABASE ${database}`);

    try {
      for (const file of [
        "0000_stiff_morbius.sql",
        "0001_rate_limit_audit_timestamps.sql",
        "0002_futuristic_rattler.sql",
        "0003_workable_polaris.sql",
        "0004_adorable_deadpool.sql",
      ]) {
        await apply(file);
      }

      await fixture().sql(
        "INSERT INTO auth_user (id,email,name) VALUES ('check-in-upgrade','check-in-upgrade@example.test','Synthetic upgrade'); INSERT INTO gloups_account (id,identity_id) VALUES ('22222222-2222-4222-8222-222222222222','check-in-upgrade'); INSERT INTO companion_settings (account_id,decided_at,revision,storage_granted,wording_version) VALUES ('22222222-2222-4222-8222-222222222222',now(),1,true,'health-storage-v1'); INSERT INTO companion_command_receipt (account_id,digest,kind,request_id,revision) VALUES ('22222222-2222-4222-8222-222222222222',repeat('a',64),'settings','33333333-3333-4333-8333-333333333333',1)",
        database
      );
      await apply("0005_smooth_mysterio.sql");
      expect(
        await fixture().sql("SELECT revision FROM companion_settings", database)
      ).toBe("1");
      expect(
        await fixture().sql(
          "SELECT kind FROM companion_command_receipt",
          database
        )
      ).toBe("settings");
      await fixture().sql(
        "INSERT INTO companion_day (account_id,date,revision,energy,mood,observed_at,time_zone,recorded_at,updated_at) VALUES ('22222222-2222-4222-8222-222222222222','2026-10-30',1,2,4,'2026-10-30T18:15:00Z','Europe/Helsinki',now(),now())",
        database
      );
      expect(
        await fixture().sql(
          "SELECT energy || ':' || mood FROM companion_day",
          database
        )
      ).toBe("2:4");
      await apply("0006_known_ares.sql");
      expect(
        await fixture().sql(
          "SELECT energy || ':' || mood || ':' || deleted FROM companion_day",
          database
        )
      ).toBe("2:4:false");
      await assert.rejects(
        fixture().sql("UPDATE companion_day SET deleted=true", database)
      );
      await fixture().sql(
        "UPDATE companion_day SET deleted=true, revision=2, energy=NULL, mood=NULL, note=NULL, observed_at=NULL, time_zone=NULL, recorded_at=NULL, updated_at=NULL",
        database
      );
      expect(
        await fixture().sql(
          "SELECT revision || ':' || deleted FROM companion_day",
          database
        )
      ).toBe("2:true");
      await apply("0007_smiling_major_mapleleaf.sql");
      expect(
        await fixture().sql("SELECT count(*) FROM apple_health_sleep", database)
      ).toBe("0");
      expect(
        await fixture().sql(
          "SELECT revision || ':' || deleted FROM companion_day",
          database
        )
      ).toBe("2:true");

      for (const file of [
        "0008_graceful_sheva_callister.sql",
        "0009_watery_the_captain.sql",
        "0010_salty_rick_jones.sql",
        "0011_apple_health_imports.sql",
        "0012_companion_meals.sql",
      ]) {
        await apply(file);
      }

      expect(
        await fixture().sql(
          "SELECT kind || ':' || revision FROM companion_command_receipt",
          database
        )
      ).toBe("settings:1");
      expect(
        await fixture().sql(
          "SELECT revision || ':' || deleted FROM companion_day",
          database
        )
      ).toBe("2:true");
      expect(
        await fixture().sql("SELECT count(*) FROM companion_meal", database)
      ).toBe("0");
      await fixture().sql(
        "INSERT INTO companion_meal (account_id, consumed_at, date, id, name, recorded_at, revision, time_zone, updated_at) VALUES ('22222222-2222-4222-8222-222222222222','2026-10-30T10:00:00Z','2026-10-30','44444444-4444-4444-8444-444444444444','Synthetic upgrade meal',now(),1,'Europe/Helsinki',now())",
        database
      );
      await apply("0013_meal_nutrition.sql");
      expect(
        await fixture().sql(
          "SELECT name || ':' || (nutrition IS NULL) FROM companion_meal",
          database
        )
      ).toBe("Synthetic upgrade meal:true");
    } finally {
      await fixture().sql(`DROP DATABASE IF EXISTS ${database}`);
    }
  });

  test("strict check-in input rejects supplied ownership, missing values and false observation context", async () => {
    for (const invalid of [
      { ...original, accountId },
      { ...original, owner: accountId },
      { ...original, energy: 0 },
      { ...original, energy: undefined },
      { ...original, mood: 6 },
      { ...original, note: "" },
      { ...original, note: " ".repeat(10) },
      { ...original, note: "x".repeat(501) },
      { ...original, timeZone: "Not/A_Zone" },
      { ...original, calendarDate: "2026-02-30" },
      { ...original, observedAt: "2026-10-29T12:00:00Z" },
    ]) {
      const response = await raw(JSON.stringify(invalid));
      expect(response.status).toBe(400);
      expect(apiErrorSchema.parse(await response.json()).error.code).toBe(
        "INVALID_REQUEST"
      );
    }

    expect(await fixture().sql("SELECT count(*) FROM companion_day")).toBe("0");
  });

  test("the generated submit boundary rejects malformed timestamps before dispatch", async () => {
    let fetchCalls = 0;

    const observedClient = createCompanionClient(
      fixture().url,
      () => Promise.resolve(aliceCookie),
      {
        fetch: (input, init) => {
          fetchCalls += 1;

          return fetch(input, init);
        },
      }
    );

    await assert.rejects(
      observedClient.submit({ ...original, observedAt: "not-an-instant" }),
      { name: "ZodError" }
    );
    expect(fetchCalls).toBe(0);
  });

  test("storage is explicit and a complete note-free check-in becomes committed current state", async () => {
    await assert.rejects(client().submit(createCommand("2026-10-30", 0)), {
      code: "STORAGE_REQUIRED",
      status: 403,
    });
    await client().submit(policy(true, 0));

    const result = checkInCommandResultSchema.parse(
      await client().submit(original)
    );

    expect(result.appliedRevision).toBe(1);
    assert.equal(result.day.state, "recorded");
    expect(result.day.checkIn.energy).toBe(2);
    expect(result.day.checkIn.mood).toBe(4);
    expect(Object.hasOwn(result.day.checkIn, "note")).toBe(false);
    expect(result.day.checkIn.observedAt).toBe(
      new Date(original.observedAt).toISOString()
    );
    expect(result.day.checkIn.timeZone).toBe("Europe/Helsinki");
    expect(result.day.checkIn.recordedAt === result.day.checkIn.updatedAt).toBe(
      true
    );
    expect(
      Date.parse(result.day.checkIn.recordedAt) >
        Date.parse(result.day.checkIn.observedAt)
    ).toBe(true);
    expect((await client().day(original.calendarDate)).day).toEqual(result.day);
    expect(
      await fixture().sql(
        `SELECT digest FROM companion_command_receipt WHERE account_id='${accountId}' AND request_id='${original.requestId}'`
      )
    ).toBe("a586efcfffd03f4a21d47f2f1091dad90eac4c7cb6b0ac4e906435332fc9105b");
    expect(
      await client().submit({
        ...original,
        observedAt: new Date(original.observedAt).toISOString(),
      })
    ).toEqual(result);
  });

  test("a real lost response reconciles its committed request without another record", async () => {
    const command = {
      ...createCommand("2026-10-31"),
      note: "Synthetic private check-in note",
    };

    await assert.rejects(lostResponseClient().submit(command));

    const result = checkInCommandResultSchema.parse(
      await client().result(command.requestId)
    );

    expect(result.day.state).toBe("recorded");
    expect(await client().submit(command)).toEqual(result);
    expect(await fixture().sql("SELECT count(*) FROM companion_day")).toBe("2");
  });

  test("concurrent duplicates converge and neither changed requests nor new creates overwrite a day", async () => {
    const command = createCommand("2026-10-29");

    const results = await Promise.all([
      client().submit(command),
      client().submit(command),
    ]);

    expect(results[0]).toEqual(results[1]);
    await assert.rejects(client().submit({ ...command, mood: 1 }), {
      code: "COMMAND_CONFLICT",
      status: 409,
    });
    await assert.rejects(client().submit(createCommand("2026-10-29")), {
      code: "REVISION_CONFLICT",
      status: 409,
    });
    await assert.rejects(
      client().submit({
        ...createCommand("2026-10-29"),
        expectedDayRevision: 1,
      }),
      { code: "REVISION_CONFLICT", status: 409 }
    );
    expect(await fixture().sql("SELECT count(*) FROM companion_day")).toBe("3");
  });

  test("another admitted account cannot read a guessed request or overwrite the same dated record", async () => {
    expect((await otherClient().day(original.calendarDate)).day).toEqual({
      date: original.calendarDate,
      retained: false,
      revision: 0,
      state: "restricted",
    });
    await assert.rejects(otherClient().result(original.requestId), {
      code: "NOT_FOUND",
      status: 404,
    });
    await otherClient().submit(policy(true, 0));

    const result = checkInCommandResultSchema.parse(
      await otherClient().submit({ ...original, energy: 5 })
    );

    assert.equal(result.day.state, "recorded");
    expect(result.day.checkIn.energy).toBe(5);
    const aliceDay = (await client().day(original.calendarDate)).day;
    assert.equal(aliceDay.state, "recorded");
    expect(aliceDay.checkIn.energy).toBe(2);
    expect(
      (
        await raw(
          JSON.stringify({ ...original, accountId, requestId: randomUUID() }),
          bobCookie
        )
      ).status
    ).toBe(400);
    expect((await raw(JSON.stringify(original), "")).status).toBe(401);
  });

  test("withdrawal hides old receipt values and regrant never admits a stale draft", async () => {
    const stale = createCommand("2026-10-28");
    await client().submit(policy(false, 1));
    await assert.rejects(client().submit(stale), {
      code: "REVISION_CONFLICT",
      status: 409,
    });
    await assert.rejects(
      client().submit({ ...stale, expectedSettingsRevision: 2 }),
      { code: "STORAGE_REQUIRED", status: 403 }
    );

    const replay = checkInCommandResultSchema.parse(
      await client().submit(original)
    );

    expect(replay.day).toEqual({
      date: original.calendarDate,
      retained: true,
      revision: 1,
      state: "restricted",
    });
    expect(await client().result(original.requestId)).toEqual(replay);
    expect((await client().day(original.calendarDate)).day).toEqual(replay.day);
    await client().submit(policy(true, 2));
    await assert.rejects(client().submit(stale), {
      code: "REVISION_CONFLICT",
      status: 409,
    });
    await client().submit({ ...stale, expectedSettingsRevision: 3 });
  });

  test("recorded values survive database and API restart and a new session without telemetry leakage", async () => {
    await fixture().restartDatabase();
    await fixture().restartApi();
    const response = await auth("sign-in/email", alice);
    expect(response.status).toBe(200);
    aliceCookie = cookieFrom(response);
    const { day } = await client().day(original.calendarDate);
    assert.equal(day.state, "recorded");
    expect(day.checkIn.energy).toBe(2);
    expect(day.checkIn.mood).toBe(4);
    expect(Object.hasOwn(day.checkIn, "note")).toBe(false);

    const replay = checkInCommandResultSchema.parse(
      await client().result(original.requestId)
    );

    expect(replay.day).toEqual(day);
    expect(await fixture().sql("SELECT count(*) FROM companion_day")).toBe("5");
    const metrics = await fetch(`${fixture().metricsUrl}/metrics`);
    const output = `${fixture().diagnostics()}${await metrics.text()}`;

    for (const value of [
      accountId,
      original.calendarDate,
      "Synthetic private check-in note",
    ]) {
      expect(output.includes(value)).toBe(false);
    }
  });

  test("edit and delete bodies reject supplied owners and observation rewriting", async () => {
    const edit = editCommand(original.calendarDate, 1);
    const remove = deleteCommand(original.calendarDate, 1);

    for (const input of [
      { ...edit, accountId },
      { ...edit, owner: accountId },
      { ...edit, observedAt: original.observedAt },
      { ...edit, timeZone: "UTC" },
      { ...edit, energy: 0 },
      { ...edit, mood: undefined },
      { ...remove, accountId },
      { ...remove, expectedSettingsRevision: 3 },
    ]) {
      const response = await raw(JSON.stringify(input));
      expect(response.status).toBe(400);
      expect(apiErrorSchema.parse(await response.json()).error.code).toBe(
        "INVALID_REQUEST"
      );
    }
  });

  test("edits preserve original observation and recording times and blank-note removal survives reload", async () => {
    const before = (await client().day(original.calendarDate)).day;
    assert.equal(before.state, "recorded");
    firstEdit = {
      ...editCommand(original.calendarDate, 1),
      note: "Corrected synthetic check-in note",
    };

    const edited = checkInCommandResultSchema.parse(
      await client().submit(firstEdit)
    );

    assert.equal(edited.day.state, "recorded");
    expect(edited.day.revision).toBe(2);
    expect(edited.day.checkIn.energy).toBe(4);
    expect(edited.day.checkIn.mood).toBe(2);
    expect(edited.day.checkIn.note).toBe(firstEdit.note);
    expect(edited.day.checkIn.observedAt).toBe(before.checkIn.observedAt);
    expect(edited.day.checkIn.recordedAt).toBe(before.checkIn.recordedAt);
    expect(edited.day.checkIn.timeZone).toBe(before.checkIn.timeZone);
    expect(
      Date.parse(edited.day.checkIn.updatedAt) >=
        Date.parse(before.checkIn.updatedAt)
    ).toBe(true);

    const cleared = checkInCommandResultSchema.parse(
      await client().submit({
        ...editCommand(original.calendarDate, 2),
        energy: 3,
        mood: 5,
      })
    );

    assert.equal(cleared.day.state, "recorded");
    expect(cleared.day.revision).toBe(3);
    expect(Object.hasOwn(cleared.day.checkIn, "note")).toBe(false);
    expect((await client().day(original.calendarDate)).day).toEqual(
      cleared.day
    );
    expect(
      checkInCommandResultSchema.parse(await client().submit(firstEdit)).day
    ).toEqual(cleared.day);
    expect(
      checkInCommandResultSchema.parse(
        await client().result(firstEdit.requestId)
      ).day
    ).toEqual(cleared.day);
  });

  test("stale revisions and changed edit payloads cannot overwrite a newer record or another account", async () => {
    assert.ok(firstEdit);
    await assert.rejects(client().submit({ ...firstEdit, energy: 5 }), {
      code: "COMMAND_CONFLICT",
      status: 409,
    });
    await assert.rejects(
      client().submit(editCommand(original.calendarDate, 1)),
      { code: "REVISION_CONFLICT", status: 409 }
    );
    await assert.rejects(client().submit(editCommand("2026-10-31", 1, 2)), {
      code: "REVISION_CONFLICT",
      status: 409,
    });
    await assert.rejects(
      otherClient().submit(editCommand(original.calendarDate, 3, 1)),
      { code: "REVISION_CONFLICT", status: 409 }
    );
    await assert.rejects(otherClient().submit(deleteCommand("2026-10-31", 1)), {
      code: "REVISION_CONFLICT",
      status: 409,
    });
    await assert.rejects(otherClient().result(firstEdit.requestId), {
      code: "NOT_FOUND",
      status: 404,
    });
    const current = (await client().day(original.calendarDate)).day;
    assert.equal(current.state, "recorded");
    expect(current.revision).toBe(3);
    expect(current.checkIn.energy).toBe(3);
    const other = (await otherClient().day(original.calendarDate)).day;
    assert.equal(other.state, "recorded");
    expect(other.checkIn.energy).toBe(5);
  });

  test("a real lost edit response retries its stable identity without creating another revision", async () => {
    const command: EditCommand = {
      ...editCommand("2026-10-29", 1),
      energy: 5,
      mood: 1,
      note: "Persistent synthetic correction",
    };

    await assert.rejects(lostResponseClient().submit(command));

    const result = checkInCommandResultSchema.parse(
      await client().result(command.requestId)
    );

    assert.equal(result.day.state, "recorded");
    expect(result.day.revision).toBe(2);
    expect(result.day.checkIn.energy).toBe(5);
    expect(await client().submit(command)).toEqual(result);
    expect(await fixture().sql("SELECT count(*) FROM companion_day")).toBe("5");
    expect(
      await fixture().sql(
        `SELECT count(*) FROM companion_command_receipt WHERE account_id='${accountId}' AND request_id='${command.requestId}'`
      )
    ).toBe("1");
  });

  test("a lost delete response clears health payload and old receipts return the current tombstone", async () => {
    assert.ok(firstEdit);
    firstRemoval = deleteCommand(original.calendarDate, 3);

    await assert.rejects(lostResponseClient().submit(firstRemoval));

    const removed = checkInCommandResultSchema.parse(
      await client().result(firstRemoval.requestId)
    );

    expect(removed.day).toEqual({
      date: original.calendarDate,
      revision: 4,
      state: "empty",
    });
    expect((await client().day(original.calendarDate)).day).toEqual(
      removed.day
    );
    expect(
      await fixture().sql(
        `SELECT deleted AND energy IS NULL AND mood IS NULL AND note IS NULL AND observed_at IS NULL AND time_zone IS NULL AND recorded_at IS NULL AND updated_at IS NULL FROM companion_day WHERE account_id='${accountId}' AND date='${original.calendarDate}'`
      )
    ).toBe("t");
    expect(
      checkInCommandResultSchema.parse(await client().submit(original)).day
    ).toEqual(removed.day);
    expect(
      checkInCommandResultSchema.parse(await client().submit(firstEdit)).day
    ).toEqual(removed.day);
    expect(await client().submit(firstRemoval)).toEqual(removed);
    expect(
      checkInCommandResultSchema.parse(
        await client().submit(deleteCommand(original.calendarDate, 4))
      ).day
    ).toEqual(removed.day);
    await assert.rejects(
      client().submit(editCommand(original.calendarDate, 4)),
      { code: "REVISION_CONFLICT", status: 409 }
    );
    await assert.rejects(client().submit(deleteCommand("2026-01-01", 0)), {
      code: "NOT_FOUND",
      status: 404,
    });
  });

  test("recreation advances the tombstone and delayed deletes cannot remove the new record", async () => {
    assert.ok(firstRemoval);

    const recreated = checkInCommandResultSchema.parse(
      await client().submit({
        ...original,
        expectedDayRevision: 4,
        expectedSettingsRevision: 3,
        requestId: randomUUID(),
      })
    );

    assert.equal(recreated.day.state, "recorded");
    expect(recreated.day.revision).toBe(5);
    expect(
      checkInCommandResultSchema.parse(await client().submit(firstRemoval)).day
    ).toEqual(recreated.day);
    await assert.rejects(
      client().submit(deleteCommand(original.calendarDate, 3)),
      { code: "REVISION_CONFLICT", status: 409 }
    );
    await assert.rejects(
      client().submit(editCommand(original.calendarDate, 4)),
      { code: "REVISION_CONFLICT", status: 409 }
    );

    const removed = checkInCommandResultSchema.parse(
      await client().submit(deleteCommand(original.calendarDate, 5))
    );

    expect(removed.day).toEqual({
      date: original.calendarDate,
      revision: 6,
      state: "empty",
    });
    expect(
      checkInCommandResultSchema.parse(
        await client().result(original.requestId)
      ).day
    ).toEqual(removed.day);
  });

  test("withdrawal blocks edits while deletion remains admitted and account-scoped", async () => {
    await client().submit(policy(false, 3));
    expect((await client().day("2026-10-31")).day).toEqual({
      date: "2026-10-31",
      retained: true,
      revision: 1,
      state: "restricted",
    });
    await assert.rejects(client().submit(editCommand("2026-10-31", 1, 4)), {
      code: "STORAGE_REQUIRED",
      status: 403,
    });
    const command = deleteCommand("2026-10-31", 1);

    const removed = checkInCommandResultSchema.parse(
      await client().submit(command)
    );

    expect(removed.day).toEqual({
      date: "2026-10-31",
      retained: false,
      revision: 2,
      state: "restricted",
    });
    expect(await client().submit(command)).toEqual(removed);
    await assert.rejects(otherClient().result(command.requestId), {
      code: "NOT_FOUND",
      status: 404,
    });
    expect(
      await fixture().sql(
        `SELECT deleted AND note IS NULL AND energy IS NULL AND observed_at IS NULL FROM companion_day WHERE account_id='${accountId}' AND date='2026-10-31'`
      )
    ).toBe("t");
    await client().submit(policy(true, 4));
    await assert.rejects(client().submit(editCommand("2026-10-29", 2, 3)), {
      code: "REVISION_CONFLICT",
      status: 409,
    });
  });

  test("corrections and removals survive database restart and a new session without telemetry leakage", async () => {
    await fixture().restartDatabase();
    await fixture().restartApi();
    const response = await auth("sign-in/email", alice);
    expect(response.status).toBe(200);
    aliceCookie = cookieFrom(response);
    expect((await client().day(original.calendarDate)).day).toEqual({
      date: original.calendarDate,
      revision: 6,
      state: "empty",
    });
    expect((await client().day("2026-10-31")).day).toEqual({
      date: "2026-10-31",
      revision: 2,
      state: "empty",
    });
    const { day } = await client().day("2026-10-29");
    assert.equal(day.state, "recorded");
    expect(day.revision).toBe(2);
    expect(day.checkIn.energy).toBe(5);
    expect(day.checkIn.mood).toBe(1);
    expect(day.checkIn.note).toBe("Persistent synthetic correction");
    expect(
      await fixture().sql("SELECT count(*) FROM companion_day WHERE deleted")
    ).toBe("2");
    const metrics = await fetch(`${fixture().metricsUrl}/metrics`);
    const output = `${fixture().diagnostics()}${await metrics.text()}`;

    for (const value of [
      accountId,
      original.calendarDate,
      "Corrected synthetic check-in note",
      "Persistent synthetic correction",
    ]) {
      expect(output.includes(value)).toBe(false);
    }
  });

  test("withdrawal queued ahead of a fresh edit rejects it and hides the retained day", async () => {
    const { sql } = fixture();
    const date = "2026-10-27";
    const settings = await client().settings();
    const grant = await client().submit(policy(true, settings.revision));
    await client().submit(createCommand(date, grant.settings.revision));

    const before = await client().day(date);
    assert.equal(before.day.state, "recorded");
    const withdrawal = policy(false, before.settings.revision);

    const edit = editCommand(
      date,
      before.day.revision,
      before.settings.revision
    );

    const storedDay = () =>
      sql(
        `SELECT row_to_json(companion_day) FROM companion_day WHERE account_id = '${accountId}' AND date = '${date}'`
      );

    const persisted = await storedDay();

    const ownerWaiters = `
      SELECT count(*) FROM pg_locks
      JOIN pg_stat_activity USING (pid)
      WHERE datname = current_database() AND wait_event_type = 'Lock'
        AND relation = 'gloups_account'::regclass AND mode = 'RowShareLock'
    `;

    const gate = sql(`
      SET lock_timeout = '3s';
      DO $race$
      DECLARE deadline timestamptz := clock_timestamp() + interval '3 seconds';
      BEGIN
        PERFORM id FROM gloups_account WHERE id = '${accountId}' FOR UPDATE;
        PERFORM pg_advisory_xact_lock(1);
        LOOP
          PERFORM pg_stat_clear_snapshot();
          EXIT WHEN (${ownerWaiters}) = 2;
          IF clock_timestamp() >= deadline THEN
            RAISE EXCEPTION 'Companion requests did not queue together';
          END IF;
          PERFORM pg_sleep(0.02);
        END LOOP;
      END;
      $race$;
    `);

    const requests = [
      gate,
      waitFor(
        async () =>
          (await sql("SELECT NOT pg_try_advisory_xact_lock(1)")) === "t",
        3000
      ).then(() => client().submit(withdrawal)),
      waitFor(async () => (await sql(ownerWaiters)) === "1", 3000).then(() =>
        assert.rejects(client().submit(edit), {
          code: "REVISION_CONFLICT",
          status: 409,
        })
      ),
    ] as const;

    const [, withdrawn] = await Promise.all(requests).finally(() =>
      Promise.allSettled(requests)
    );

    expect(withdrawn.appliedRevision).toBe(before.settings.revision + 1);
    expect(withdrawn.settings.revision).toBe(withdrawn.appliedRevision);
    expect(withdrawn.settings.storage?.granted).toBe(false);
    expect(await client().result(withdrawal.requestId)).toEqual(withdrawn);
    expect(await client().day(date)).toEqual({
      day: {
        date,
        retained: true,
        revision: before.day.revision,
        state: "restricted",
      },
      settings: withdrawn.settings,
    });
    expect(await storedDay()).toBe(persisted);
    await assert.rejects(client().result(edit.requestId), {
      code: "NOT_FOUND",
      status: 404,
    });
  });

  test("a failed settings receipt rolls back the decision and the same command can retry", async () => {
    const { sql } = fixture();
    const before = await client().settings();
    const command = policy(true, before.revision);
    const revision = before.revision + 1;

    const persisted = () =>
      sql(`
      SELECT
        (SELECT count(*) FROM companion_purpose_decision
          WHERE account_id = '${accountId}' AND revision = ${revision}),
        (SELECT count(*) FROM companion_command_receipt
          WHERE account_id = '${accountId}' AND request_id = '${command.requestId}')
    `);

    await sql(`
      ALTER TABLE companion_command_receipt ADD CONSTRAINT synthetic_receipt_failure
      CHECK (account_id <> '${accountId}' OR request_id <> '${command.requestId}');
    `);

    try {
      const failure = await raw(JSON.stringify(command));
      expect(failure.status).toBe(503);
      expect(apiErrorSchema.parse(await failure.json()).error).toEqual({
        code: "SERVICE_UNAVAILABLE",
        requestId: failure.headers.get("x-request-id"),
      });
      expect(await client().settings()).toEqual(before);
      expect(await persisted()).toBe("0|0");
      await assert.rejects(client().result(command.requestId), {
        code: "NOT_FOUND",
        status: 404,
      });
    } finally {
      await sql(
        "ALTER TABLE companion_command_receipt DROP CONSTRAINT synthetic_receipt_failure"
      );
    }

    const applied = await client().submit(command);
    expect(applied.appliedRevision).toBe(revision);
    expect(applied.settings.revision).toBe(revision);
    expect(applied.settings.storage?.granted).toBe(true);
    expect(await client().submit(command)).toEqual(applied);
    expect(await client().result(command.requestId)).toEqual(applied);
    expect(await client().settings()).toEqual(applied.settings);
    expect(await persisted()).toBe("1|1");
  });

  test("a saved check-in keeps its original date if time zone rules place its instant on another day", async () => {
    const date = "2026-10-23";
    const settings = await client().settings();
    const command = createCommand(date, settings.revision);

    const originalResult = checkInCommandResultSchema.parse(
      await client().submit(command)
    );

    assert.equal(originalResult.day.state, "recorded");

    const observedAt = "2026-10-23T23:30:00.000Z";
    await fixture().sql(`
      UPDATE companion_day SET observed_at = '${observedAt}'
        WHERE account_id = '${accountId}' AND date = '${date}'
    `);

    const beforeEdit = await client().day(date);
    expect(beforeEdit.day).toEqual({
      ...originalResult.day,
      checkIn: { ...originalResult.day.checkIn, observedAt },
    });

    const edited = checkInCommandResultSchema.parse(
      await client().submit(
        editCommand(date, originalResult.appliedRevision, settings.revision)
      )
    );

    assert.equal(edited.day.state, "recorded");
    expect(edited.day.date).toBe(date);
    expect(edited.day.checkIn.observedAt).toBe(observedAt);
    expect(edited.day.checkIn.recordedAt).toBe(
      originalResult.day.checkIn.recordedAt
    );
    expect(edited.day.checkIn.timeZone).toBe(
      originalResult.day.checkIn.timeZone
    );
    expect(await client().submit(command)).toEqual({
      ...edited,
      appliedRevision: originalResult.appliedRevision,
      requestId: command.requestId,
    });
  });
});
