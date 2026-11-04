import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { startHarness } from "@e2e/api/harness";
import {
  healthStoragePurpose,
  mealCommandResultSchema,
} from "@gloups/contracts";
import type { CompanionCommand } from "@gloups/contracts";
import {
  AccountApiError,
  createCompanionClient,
} from "@gloups/contracts/client";
import { afterAll, beforeAll, describe, expect, test } from "e2e";

type Harness = Awaited<ReturnType<typeof startHarness>>;

const date = "2026-10-29";
const nextDay = "2026-10-30";

const create: Extract<CompanionCommand, { kind: "create_meal" }> = {
  calendarDate: date,
  consumedAt: "2026-10-28T22:15:00Z",
  details: null,
  expectedSettingsRevision: 1,
  kind: "create_meal",
  name: "Synthetic toast",
  requestId: randomUUID(),
  timeZone: "Europe/Helsinki",
};

const edit: Extract<CompanionCommand, { kind: "edit_meal" }> = {
  ...create,
  details: "Synthetic edit",
  expectedMealRevision: 1,
  kind: "edit_meal",
  mealId: create.requestId,
  name: "Synthetic rye toast",
  requestId: randomUUID(),
};

const policy = (granted: boolean, revision: number): CompanionCommand => ({
  expectedSettingsRevision: revision,
  focus: null,
  kind: "settings",
  requestId: randomUUID(),
  storage: { granted, wordingVersion: healthStoragePurpose.wordingVersion },
});

const rejectCode = async (action: Promise<unknown>, code: string) => {
  await assert.rejects(
    action,
    (error) => error instanceof AccountApiError && error.code === code
  );
};

describe("dated manual meal diary", { serial: true }, () => {
  let harness: Harness | undefined;
  let aliceCookie = "";
  let bobCookie = "";

  const fixture = () => {
    assert.ok(harness);

    return harness;
  };

  const client = (cookie = aliceCookie) =>
    createCompanionClient(fixture().url, () => Promise.resolve(cookie));

  const register = async () => {
    const account = {
      email: `${randomUUID()}@example.test`,
      name: "Synthetic meal tester",
      password: `Synthetic-${randomUUID()}`,
    };

    const auth = (path: string) =>
      fetch(`${fixture().url}/api/auth/${path}`, {
        body: JSON.stringify(account),
        headers: { "content-type": "application/json", origin: fixture().url },
        method: "POST",
      });

    expect((await auth("sign-up/email")).status).toBe(200);

    const message = fixture().sink.messages.find(
      (item) => item.recipient === account.email && item.kind === "verification"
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

  beforeAll(async () => {
    harness = await startHarness();
    aliceCookie = await register();
    bobCookie = await register();
  });

  afterAll(async () => {
    await harness?.close();
  });

  test("an interrupted response can be retried and the past meal survives restart", async () => {
    await rejectCode(
      client().submit({ ...create, expectedSettingsRevision: 0 }),
      "STORAGE_REQUIRED"
    );
    await client().submit(policy(true, 0));

    const withoutResponse = createCompanionClient(
      fixture().url,
      () => Promise.resolve(aliceCookie),
      {
        fetch: async (input, init) => {
          const response = await fetch(input, init);
          assert.equal(response.status, 201);
          await response.arrayBuffer();
          throw new TypeError("Synthetic connection lost after commit");
        },
      }
    );

    await assert.rejects(withoutResponse.submit(create));
    const retry = mealCommandResultSchema.parse(await client().submit(create));
    expect(retry.appliedRevision).toBe(1);
    expect(retry.mealDay.meals).toHaveLength(1);
    const [meal] = retry.mealDay.meals;
    assert.ok(meal);
    expect(meal).toMatchObject({
      consumedAt: "2026-10-28T22:15:00.000Z",
      details: null,
      id: create.requestId,
      name: create.name,
      revision: 1,
      source: "manual",
      timeZone: create.timeZone,
    });
    expect(meal).not.toHaveProperty("energy");
    assert.ok(meal.recordedAt > meal.consumedAt);
    expect((await client().meals(nextDay)).mealDay.meals).toEqual([]);

    await fixture().restartDatabase();
    await fixture().restartApi();
    expect((await client().meals(date)).mealDay).toEqual(retry.mealDay);
    expect(await client().result(create.requestId)).toEqual(retry);
    await rejectCode(
      client().submit({ ...create, name: "Different payload" }),
      "COMMAND_CONFLICT"
    );
    await rejectCode(
      client().submit({
        ...create,
        calendarDate: nextDay,
        requestId: randomUUID(),
      }),
      "INVALID_REQUEST"
    );
  });

  test("edit and removal stay owner-scoped and revision-checked", async () => {
    const other = client(bobCookie);
    await other.submit(policy(true, 0));
    expect((await other.meals(date)).mealDay.meals).toEqual([]);
    await rejectCode(other.result(create.requestId), "NOT_FOUND");
    await rejectCode(other.submit(edit), "NOT_FOUND");
    const [before] = (await client().meals(date)).mealDay.meals;
    const edited = mealCommandResultSchema.parse(await client().submit(edit));
    expect(edited.mealDay.meals).toEqual([
      {
        ...before,
        details: edit.details,
        name: edit.name,
        revision: 2,
        updatedAt: edited.mealDay.meals[0]?.updatedAt,
      },
    ]);
    await rejectCode(
      client().submit({
        ...edit,
        name: "Stale draft",
        requestId: randomUUID(),
      }),
      "REVISION_CONFLICT"
    );

    await client().submit(policy(false, 1));
    expect((await client().meals(date)).mealDay.meals).toEqual([]);
    expect(
      mealCommandResultSchema.parse(await client().result(create.requestId))
        .mealDay.meals
    ).toEqual([]);

    const remove: CompanionCommand = {
      calendarDate: date,
      expectedMealRevision: 2,
      kind: "delete_meal",
      mealId: create.requestId,
      requestId: randomUUID(),
    };

    await rejectCode(other.submit(remove), "NOT_FOUND");

    const removed = mealCommandResultSchema.parse(
      await client().submit(remove)
    );

    expect(removed.appliedRevision).toBe(3);
    expect(await client().submit(remove)).toEqual(removed);
    await client().submit(policy(true, 2));
    expect((await client().meals(date)).mealDay.meals).toEqual([]);
    expect(
      mealCommandResultSchema.parse(await client().submit(create)).mealDay.meals
    ).toEqual([]);
  });

  test("recorded portions recompute known totals without filling missing nutrients", async () => {
    const dateWithPortions = "2026-10-31";

    const base = {
      ...create,
      calendarDate: dateWithPortions,
      consumedAt: "2026-10-31T12:00:00Z",
      expectedSettingsRevision: 3,
    };

    const label: Extract<CompanionCommand, { kind: "create_meal" }> = {
      ...base,
      name: "Synthetic yogurt",
      nutrition: {
        basis: "per_portion",
        labelAmount: 100,
        portion: { amount: 125, unit: "g" },
        values: {
          carbohydrateGrams: null,
          energyKcal: 80,
          fatGrams: 0,
          proteinGrams: 3.25,
        },
      },
      requestId: randomUUID(),
    };

    const first = mealCommandResultSchema.parse(await client().submit(label));
    expect(first.mealDay.nutrition?.totals).toEqual({
      carbohydrateGrams: { state: "missing", value: null },
      energyKcal: { state: "complete", value: 100 },
      fatGrams: { state: "complete", value: 0 },
      proteinGrams: { state: "complete", value: 4.0625 },
    });

    const missing = {
      ...base,
      name: "Synthetic granola",
      requestId: randomUUID(),
    };

    const mixed = mealCommandResultSchema.parse(await client().submit(missing));
    expect(mixed.mealDay.nutrition?.totals).toEqual({
      carbohydrateGrams: { state: "missing", value: null },
      energyKcal: { state: "partial", value: 100 },
      fatGrams: { state: "partial", value: 0 },
      proteinGrams: { state: "partial", value: 4.0625 },
    });
    expect(
      mixed.mealDay.nutrition?.contributions.find(
        ({ mealId }) => mealId === missing.requestId
      )
    ).toEqual({
      mealId: missing.requestId,
      values: {
        carbohydrateGrams: null,
        energyKcal: null,
        fatGrams: null,
        proteinGrams: null,
      },
    });

    const input = label.nutrition;
    assert.equal(input?.basis, "per_portion");

    const portionEdit = (
      amount: number,
      expectedMealRevision: number
    ): CompanionCommand => ({
      ...label,
      expectedMealRevision,
      kind: "edit_meal",
      mealId: label.requestId,
      nutrition: { ...input, portion: { amount, unit: "g" } },
      requestId: randomUUID(),
    });

    await client().submit(portionEdit(200, 1));
    const scaled = await client().meals(dateWithPortions);
    expect(scaled.mealDay.nutrition?.totals.proteinGrams).toEqual({
      state: "partial",
      value: 6.5,
    });

    const restored = mealCommandResultSchema.parse(
      await client().submit(portionEdit(125, 2))
    );

    expect(restored.mealDay.nutrition).toEqual(mixed.mealDay.nutrition);
    await client().submit({
      calendarDate: dateWithPortions,
      expectedMealRevision: 3,
      kind: "delete_meal",
      mealId: label.requestId,
      requestId: randomUUID(),
    });
    const remaining = await client().meals(dateWithPortions);
    expect(remaining.mealDay.nutrition?.totals.energyKcal).toEqual({
      state: "missing",
      value: null,
    });

    const invalid = await fetch(`${fixture().url}/api/companion/commands`, {
      body: JSON.stringify({
        ...label,
        nutrition: { ...input, portion: { amount: 125, unit: "unknown" } },
        requestId: randomUUID(),
      }),
      headers: { "content-type": "application/json", cookie: aliceCookie },
      method: "POST",
    });

    expect(invalid.status).toBe(400);
    expect((await client().meals(dateWithPortions)).mealDay).toEqual(
      remaining.mealDay
    );
  });
});
