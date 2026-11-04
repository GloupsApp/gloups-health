import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { startHarness, waitFor } from "@e2e/api/harness";
import {
  healthStoragePurpose,
  inferenceContextSchema,
} from "@gloups/contracts";
import type { BriefRequest } from "@gloups/contracts";
import {
  createAppleHealthClient,
  createCompanionClient,
} from "@gloups/contracts/client";
import { expect, test } from "e2e";
import { z } from "zod";

type Harness = Awaited<ReturnType<typeof startHarness>>;

type Client = ReturnType<typeof createCompanionClient>;

const selection = (offset = 1) => {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() - offset);

  return { date: day.toISOString().slice(0, 10), timeZone: "Etc/UTC" };
};

const account = async (harness: Harness) => {
  const input = {
    email: `${randomUUID()}@example.test`,
    name: "Synthetic inference",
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

  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

  const client = createCompanionClient(harness.url, () =>
    Promise.resolve(cookie)
  );

  await client.submit({
    expectedSettingsRevision: 0,
    focus: null,
    kind: "settings",
    requestId: randomUUID(),
    storage: {
      granted: true,
      wordingVersion: healthStoragePurpose.wordingVersion,
    },
  });

  return {
    client,
    health: createAppleHealthClient(harness.url, () => Promise.resolve(cookie)),
  };
};

const setSharing = async (client: Client, granted: boolean) => {
  const current = await client.sharing();
  assert.notEqual(current.state, "unavailable");
  assert.ok("policy" in current);

  return client.changeSharing({
    expectedGeneration: current.generation,
    granted,
    policyKey: current.policy.key,
    requestId: randomUUID(),
  });
};

const preview = async (client: Client, day = selection()) => {
  const context = await client.previewContext(day);
  assert.equal(context.state, "ready");

  const request: BriefRequest = {
    ...day,
    contextRevision: context.revision,
    requestId: randomUUID(),
  };

  return { context, request };
};

const checkIn = (client: Client, day = selection()) =>
  client.submit({
    calendarDate: day.date,
    energy: 4,
    expectedDayRevision: 0,
    expectedSettingsRevision: 1,
    kind: "create_check_in",
    mood: 3,
    note: "Private synthetic check-in text",
    observedAt: `${day.date}T12:00:00Z`,
    requestId: randomUUID(),
    timeZone: day.timeZone,
  });

const deleteCheckIn = (client: Client, day = selection()) =>
  client.submit({
    calendarDate: day.date,
    expectedDayRevision: 1,
    kind: "delete_check_in",
    requestId: randomUUID(),
  });

const conflictingSteps = async (
  health: ReturnType<typeof createAppleHealthClient>,
  day: ReturnType<typeof selection>
) => {
  const { signal } = new AbortController();
  const deviceId = randomUUID();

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

  const sample = {
    endsAt: `${day.date}T10:00:00Z`,
    id: randomUUID(),
    kind: "steps",
    recordedAt: null,
    source: {
      id: "synthetic.watch",
      name: "Synthetic watch",
      productType: "Watch",
    },
    startsAt: `${day.date}T09:00:00Z`,
    timeZone: day.timeZone,
    unit: "count",
    value: 0,
  } as const;

  await health.sync(
    {
      added: [
        sample,
        {
          ...sample,
          id: randomUUID(),
          source: {
            id: "synthetic.phone",
            name: "Synthetic phone",
            productType: "Phone",
          },
          value: 123,
        },
      ],
      anchor: "synthetic-brief-overlap",
      deviceId,
      expectedRevision: 0,
      expectedSettingsRevision: 1,
      generation: connected.connection.generation,
      removed: [],
      replaceSince: null,
      stream: "steps",
    },
    signal
  );
};

const control = (harness: Harness) => ({
  mode: async (mode: "normal" | "hold" | "invalid" | "failure") => {
    const response = await fetch(`${harness.url}/__fixture/inference/${mode}`, {
      method: "POST",
    });

    expect(response.status).toBe(201);
  },
  read: async () =>
    z
      .strictObject({
        calls: z.number().int(),
        last: inferenceContextSchema.nullable(),
      })
      .parse(await (await fetch(`${harness.url}/__fixture/inference`)).json()),
});

test("the provider receives the exact authorized preview and retries replay one grounded brief", async () => {
  const harness = await startHarness({
    inferenceFixture: true,
    localAppleHealthImports: true,
    localSyntheticCompanion: true,
  });

  try {
    const { client: owner, health } = await account(harness);
    const { client: other } = await account(harness);
    const provider = control(harness);
    const day = selection();

    const noPermission = await owner.generateBrief({
      ...day,
      contextRevision: "a".repeat(64),
      requestId: randomUUID(),
    });

    expect(noPermission.state).toBe("permission_required");
    expect((await provider.read()).calls).toBe(0);
    await setSharing(owner, true);
    await checkIn(owner, day);
    await conflictingSteps(health, day);
    await harness.sql(
      "UPDATE apple_health_movement SET imported_at = now() - interval '2 days'"
    );
    const { context, request } = await preview(owner, day);
    const brief = await owner.generateBrief(request);
    assert.equal(brief.state, "ready");
    expect(await provider.read()).toEqual({ calls: 1, last: context });
    expect(brief.observations).toMatchObject([
      {
        date: day.date,
        kind: "energy",
        sources: [{ reference: `${day.date}:energy:1` }],
        value: 4,
      },
      {
        date: day.date,
        kind: "mood",
        sources: [{ reference: `${day.date}:mood:1` }],
        value: 3,
      },
      {
        conflicting: true,
        date: day.date,
        freshness: "stale",
        kind: "steps",
        sources: [
          { reference: `${day.date}:steps:1`, source: "Synthetic watch" },
        ],
        value: 0,
      },
    ]);
    expect(brief.missing).toEqual(["asleep", "meals"]);
    expect(await owner.generateBrief(request)).toEqual(brief);
    expect(
      await owner.generateBrief({ ...request, requestId: randomUUID() })
    ).toEqual(brief);
    expect((await provider.read()).calls).toBe(1);
    expect(
      await harness.sql("SELECT count(*) FROM companion_inference_attempt")
    ).toBe("1");
    expect(
      await harness.sql(
        "SELECT allocated_units FROM companion_inference_budget"
      )
    ).toBe("1");
    expect(await other.brief(day)).toEqual({ state: "empty" });
    await assert.rejects(
      owner.generateBrief({ ...request, contextRevision: "b".repeat(64) }),
      { code: "COMMAND_CONFLICT" }
    );

    await harness.restartApi();
    expect(await owner.brief(day)).toEqual(brief);
    expect(await owner.generateBrief(request)).toEqual(brief);
    expect((await provider.read()).calls).toBe(0);
    await deleteCheckIn(owner, day);
    expect(await owner.brief(day)).toEqual({
      requestId: request.requestId,
      state: "outdated",
    });
    expect(
      (await owner.generateBrief((await preview(owner, selection(6))).request))
        .state
    ).toBe("insufficient");
    assert.doesNotMatch(
      harness.diagnostics(),
      /Private synthetic check-in text/u
    );
  } finally {
    await harness.close();
  }
});

test("concurrent accounts share a hard cap and pause leaves the diary usable", async () => {
  const harness = await startHarness({
    inferenceAccountLimit: 2,
    inferenceFixture: true,
    inferenceGlobalUnits: 5,
    localSyntheticCompanion: true,
  });

  try {
    const { client: first } = await account(harness);
    const { client: second } = await account(harness);
    await setSharing(first, true);
    await setSharing(second, true);
    const firstRequest = (await preview(first)).request;
    const secondRequest = (await preview(second)).request;
    const provider = control(harness);
    await provider.mode("hold");
    const pending = first.generateBrief(firstRequest);
    await waitFor(async () => (await provider.read()).calls === 1);
    expect(await first.generateBrief(firstRequest)).toEqual({
      requestId: firstRequest.requestId,
      state: "pending",
    });
    expect((await second.generateBrief(secondRequest)).state).toBe(
      "global_limit"
    );
    expect(
      await harness.sql(
        "SELECT allocated_units FROM companion_inference_budget"
      )
    ).toBe("3");
    await provider.mode("normal");
    expect((await pending).state).toBe("insufficient");
    expect((await second.generateBrief(secondRequest)).state).toBe(
      "insufficient"
    );
    expect(
      (await first.generateBrief((await preview(first, selection(2))).request))
        .state
    ).toBe("insufficient");
    expect(
      (await first.generateBrief((await preview(first, selection(3))).request))
        .state
    ).toBe("account_limit");
    expect(
      await harness.sql(
        "SELECT allocated_units FROM companion_inference_budget"
      )
    ).toBe("3");

    await harness.sql("UPDATE companion_inference_control SET paused = true");
    expect(
      (
        await second.generateBrief(
          (await preview(second, selection(2))).request
        )
      ).state
    ).toBe("disabled");
    await checkIn(second, selection(2));
    expect((await second.day(selection(2).date)).day.state).toBe("recorded");
    expect((await second.history({ ...selection(), period: 7 })).state).toBe(
      "ready"
    );
    expect((await provider.read()).calls).toBe(3);
    const response = await fetch(`${harness.metricsUrl}/metrics`);
    const metrics = await response.text();
    assert.match(
      metrics,
      /gloups_api_synthetic_inference_outcomes_total\{outcome="global_limit"\} 1/u
    );
    assert.match(
      metrics,
      /gloups_api_synthetic_inference_outcomes_total\{outcome="account_limit"\} 1/u
    );
    assert.match(
      metrics,
      /gloups_api_synthetic_inference_outcomes_total\{outcome="disabled"\} 1/u
    );
    assert.match(
      metrics,
      /gloups_api_synthetic_inference_budget_units_total\{stage="reserved"\} 9/u
    );
    assert.match(
      metrics,
      /gloups_api_synthetic_inference_budget_units_total\{stage="settled"\} 3/u
    );
    assert.match(
      metrics,
      /gloups_api_synthetic_inference_budget_units_total\{stage="released"\} 6/u
    );
    assert.doesNotMatch(metrics, new RegExp(firstRequest.requestId, "u"));
    await harness.sql(
      `DELETE FROM gloups_account WHERE id = (SELECT account_id FROM companion_inference_attempt WHERE request_id = '${firstRequest.requestId}')`
    );
    expect(
      await harness.sql("SELECT count(*) FROM companion_inference_attempt")
    ).toBe("1");
    expect(
      await harness.sql(
        "SELECT allocated_units FROM companion_inference_budget"
      )
    ).toBe("3");
  } finally {
    await harness.close();
  }
});

test("invalid provider output and results from retired context stay unreadable", async () => {
  const harness = await startHarness({
    inferenceFixture: true,
    localSyntheticCompanion: true,
  });

  try {
    const { client: owner } = await account(harness);
    const provider = control(harness);
    const day = selection();
    await setSharing(owner, true);
    await checkIn(owner, day);
    const { request } = await preview(owner, day);

    await provider.mode("invalid");
    expect((await owner.generateBrief(request)).state).toBe("failed");
    await provider.mode("failure");
    const failed = { ...request, requestId: randomUUID() };
    expect((await owner.generateBrief(failed)).state).toBe("failed");
    expect((await owner.generateBrief(failed)).state).toBe("failed");
    expect((await provider.read()).calls).toBe(2);

    await provider.mode("hold");
    const retiring = { ...request, requestId: randomUUID() };
    const withdrawn = owner.generateBrief(retiring);
    await waitFor(async () => (await provider.read()).calls === 3);
    await setSharing(owner, false);
    await provider.mode("normal");
    expect(await withdrawn).toEqual({
      requestId: retiring.requestId,
      state: "permission_required",
    });
    await setSharing(owner, true);
    expect((await owner.brief(day)).state).toBe("outdated");

    await provider.mode("hold");
    const revisedRequest = (await preview(owner, day)).request;
    const revised = owner.generateBrief(revisedRequest);
    await waitFor(async () => (await provider.read()).calls === 4);
    await deleteCheckIn(owner, day);
    await provider.mode("normal");
    expect((await revised).state).toBe("outdated");
    expect(
      await harness.sql(
        "SELECT count(*) FROM companion_inference_attempt WHERE result IS NOT NULL"
      )
    ).toBe("0");
    expect(
      await harness.sql(
        "SELECT allocated_units FROM companion_inference_budget"
      )
    ).toBe("7");
  } finally {
    await harness.close();
  }
});

test("a server without the synthetic opt-in cannot dispatch", async () => {
  const harness = await startHarness({ inferenceFixture: true });

  try {
    const { client } = await account(harness);
    const day = selection();

    const attempt = await client.generateBrief({
      ...day,
      contextRevision: "a".repeat(64),
      requestId: randomUUID(),
    });

    expect(attempt.state).toBe("disabled");
    expect(await client.brief(day)).toEqual({ state: "disabled" });
    expect((await control(harness).read()).calls).toBe(0);
    expect(
      await harness.sql("SELECT count(*) FROM companion_inference_attempt")
    ).toBe("0");
  } finally {
    await harness.close();
  }
});
