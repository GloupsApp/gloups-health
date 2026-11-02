import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { startHarness } from "@e2e/api/harness";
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

    let drop = true;

    const interrupted = createCompanionClient(
      fixture().url,
      () => Promise.resolve(aliceCookie),
      {
        fetch: async (input, init) => {
          const response = await fetch(input, init);

          if (drop) {
            drop = false;
            throw new TypeError("Synthetic response lost after commit");
          }

          return response;
        },
      }
    );

    await assert.rejects(interrupted.submit(command));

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
});
