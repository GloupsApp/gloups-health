import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { startHarness, waitFor } from "@e2e/api/harness";
import {
  briefResultSchema,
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
        followUps: z.number().int(),
        last: inferenceContextSchema.nullable(),
        lastFollowUp: z
          .strictObject({
            brief: briefResultSchema,
            context: inferenceContextSchema,
            question: z.string(),
          })
          .nullable(),
      })
      .parse(await (await fetch(`${harness.url}/__fixture/inference`)).json()),
});

const question = (text: string, generation = 0) => ({
  generation,
  kind: "question" as const,
  question: text,
  requestId: randomUUID(),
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
    expect(await provider.read()).toMatchObject({ calls: 1, last: context });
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

    const movement = await owner.generateBrief(
      (await preview(owner, day)).request
    );

    assert.equal(movement.state, "ready");
    expect(movement.observations).toMatchObject([{ kind: "steps", value: 0 }]);
    const { signal } = new AbortController();
    const connection = await health.connection(signal);
    assert.equal(connection.state, "available");
    assert.ok(connection.connection);
    await health.changeConnection(
      {
        expectedGeneration: connection.connection.generation,
        kind: "remove",
      },
      signal
    );
    expect(await owner.brief(day)).toEqual({
      requestId: movement.requestId,
      state: "outdated",
    });
    expect(
      await owner.changeConversation(movement.requestId, question("Show steps"))
    ).toMatchObject({ state: "outdated" });
    expect((await provider.read()).followUps).toBe(0);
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

    const requestId = randomUUID();

    const attempt = await client.generateBrief({
      ...day,
      contextRevision: "a".repeat(64),
      requestId,
    });

    expect(attempt.state).toBe("disabled");
    expect(await client.brief(day)).toEqual({ state: "disabled" });
    expect(await client.conversation(requestId)).toEqual({ state: "disabled" });
    expect((await control(harness).read()).calls).toBe(0);
    expect(
      await harness.sql("SELECT count(*) FROM companion_inference_attempt")
    ).toBe("0");
  } finally {
    await harness.close();
  }
});

test("saved follow-ups retain dated evidence, share the budget, and replay for their owner", async () => {
  const harness = await startHarness({
    inferenceAccountLimit: 3,
    inferenceFixture: true,
    inferenceGlobalUnits: 5,
    localSyntheticCompanion: true,
  });

  try {
    const { client: owner } = await account(harness);
    const { client: other } = await account(harness);
    const day = selection();
    await setSharing(owner, true);
    await checkIn(owner, day);
    const { context, request } = await preview(owner, day);
    const brief = await owner.generateBrief(request);
    assert.equal(brief.state, "ready");

    const provider = control(harness);
    const briefId = brief.requestId;
    const ask = question("Why did you mention energy?");
    expect(await other.conversation(briefId)).toEqual({ state: "missing" });
    expect(await other.changeConversation(briefId, ask)).toEqual({
      state: "missing",
    });
    expect(await owner.conversation(briefId)).toMatchObject({
      ...day,
      briefRequestId: briefId,
      exchanges: [],
      generation: 0,
      state: "ready",
    });

    await provider.mode("hold");
    const answer = owner.changeConversation(briefId, ask);
    await waitFor(async () => (await provider.read()).followUps === 1);
    expect(await owner.changeConversation(briefId, ask)).toMatchObject({
      exchanges: [
        { question: ask.question, requestId: ask.requestId, state: "pending" },
      ],
      state: "ready",
    });
    expect((await provider.read()).lastFollowUp).toMatchObject({
      context,
      question: ask.question,
    });
    expect(
      await harness.sql(
        "SELECT allocated_units FROM companion_inference_budget"
      )
    ).toBe("4");
    await provider.mode("normal");
    const completed = await answer;
    expect(completed).toMatchObject({
      ...day,
      briefRequestId: briefId,
      exchanges: [
        {
          observations: [{ date: day.date, kind: "energy", value: 4 }],
          question: ask.question,
          requestId: ask.requestId,
          state: "answered",
        },
      ],
    });
    await assert.rejects(
      owner.changeConversation(briefId, { ...ask, question: "Show mood" }),
      { code: "COMMAND_CONFLICT" }
    );

    const unsupported = question(
      "Private synthetic question about treating a symptom"
    );

    expect(await owner.changeConversation(briefId, unsupported)).toMatchObject({
      exchanges: [
        { requestId: ask.requestId, state: "answered" },
        {
          question: unsupported.question,
          requestId: unsupported.requestId,
          state: "insufficient",
        },
      ],
    });
    expect(
      await owner.changeConversation(briefId, question("Show mood"))
    ).toMatchObject({ notice: "account_limit" });
    await setSharing(other, true);
    expect(
      (await other.generateBrief((await preview(other)).request)).state
    ).toBe("global_limit");

    const saved = await owner.conversation(briefId);
    expect((await provider.read()).followUps).toBe(2);
    await harness.restartApi();
    expect(await owner.conversation(briefId)).toEqual(saved);
    expect(await owner.changeConversation(briefId, ask)).toEqual(saved);
    expect((await provider.read()).followUps).toBe(0);
    expect(await other.conversation(briefId)).toEqual({ state: "missing" });
    const metrics = await (await fetch(`${harness.metricsUrl}/metrics`)).text();
    assert.doesNotMatch(
      metrics + harness.diagnostics(),
      /Private synthetic question|Why did you mention energy\?/u
    );
    assert.doesNotMatch(metrics, new RegExp(briefId, "u"));
  } finally {
    await harness.close();
  }
});

test("stop retains the question and clear wins against a delayed response", async () => {
  const harness = await startHarness({
    inferenceAccountLimit: 10,
    inferenceFixture: true,
    localSyntheticCompanion: true,
  });

  try {
    const { client: owner } = await account(harness);
    await setSharing(owner, true);
    await checkIn(owner);
    const { request } = await preview(owner);
    const brief = await owner.generateBrief(request);
    assert.equal(brief.state, "ready");
    const briefId = brief.requestId;
    const provider = control(harness);

    await provider.mode("failure");
    const failed = question("Show energy");
    expect(await owner.changeConversation(briefId, failed)).toMatchObject({
      exchanges: [{ question: failed.question, state: "failed" }],
    });
    await provider.mode("hold");
    const stopped = question("Explain the brief");
    const stopping = owner.changeConversation(briefId, stopped);
    await waitFor(async () => (await provider.read()).followUps === 2);
    expect(
      await owner.changeConversation(briefId, {
        generation: 0,
        kind: "stop",
        requestId: stopped.requestId,
      })
    ).toMatchObject({
      exchanges: [
        { state: "failed" },
        { question: stopped.question, state: "stopped" },
      ],
    });
    await provider.mode("normal");
    expect(await stopping).toMatchObject({
      exchanges: [
        { state: "failed" },
        { question: stopped.question, state: "stopped" },
      ],
    });
    expect(
      await harness.sql(
        `SELECT settled_units FROM companion_inference_attempt WHERE request_id = '${stopped.requestId}'`
      )
    ).toBe("1");

    const answered = question("Show mood");
    expect(await owner.changeConversation(briefId, answered)).toMatchObject({
      exchanges: [
        { state: "failed" },
        { state: "stopped" },
        { state: "answered" },
      ],
    });
    await provider.mode("hold");
    const expired = question("Show the evidence");
    const expiring = owner.changeConversation(briefId, expired);
    await waitFor(async () => (await provider.read()).followUps === 4);
    await harness.sql(
      `UPDATE companion_inference_attempt SET created_at = now() - interval '30 seconds' WHERE request_id = '${expired.requestId}'`
    );
    const interrupted = await owner.conversation(briefId);
    assert.equal(interrupted.state, "ready");
    expect(
      interrupted.exchanges.find(
        ({ requestId }) => requestId === expired.requestId
      )?.state
    ).toBe("interrupted");
    await provider.mode("normal");
    await expiring;
    await provider.mode("hold");
    const cleared = question("What evidence did you use?");
    const clearing = owner.changeConversation(briefId, cleared);
    await waitFor(async () => (await provider.read()).followUps === 5);
    expect(
      await owner.changeConversation(briefId, { generation: 0, kind: "clear" })
    ).toMatchObject({ exchanges: [], generation: 1 });
    await provider.mode("normal");
    expect(await clearing).toMatchObject({ exchanges: [], generation: 1 });
    expect(await owner.changeConversation(briefId, cleared)).toMatchObject({
      exchanges: [],
      generation: 1,
      notice: "changed",
    });
    expect(
      await harness.sql("SELECT count(*) FROM companion_conversation_question")
    ).toBe("0");
    expect(
      await harness.sql(
        "SELECT count(*) FROM companion_inference_attempt WHERE operation = 'follow_up' AND result IS NOT NULL"
      )
    ).toBe("0");
    expect(
      await harness.sql(
        `SELECT settled_units FROM companion_inference_attempt WHERE request_id = '${cleared.requestId}'`
      )
    ).toBe("1");
    expect((await provider.read()).followUps).toBe(5);
    await harness.restartApi();
    expect(await owner.conversation(briefId)).toMatchObject({
      exchanges: [],
      generation: 1,
      state: "ready",
    });
  } finally {
    await harness.close();
  }
});

test("follow-ups cannot publish or reopen after the originating permission is withdrawn", async () => {
  const harness = await startHarness({
    inferenceFixture: true,
    localSyntheticCompanion: true,
  });

  try {
    const { client: owner } = await account(harness);
    await setSharing(owner, true);
    await checkIn(owner);
    const { request } = await preview(owner);
    const brief = await owner.generateBrief(request);
    assert.equal(brief.state, "ready");

    const provider = control(harness);
    await provider.mode("hold");
    const ask = question("Show the evidence");
    const pending = owner.changeConversation(brief.requestId, ask);
    await waitFor(async () => (await provider.read()).followUps === 1);
    await setSharing(owner, false);
    await provider.mode("normal");

    const retired = {
      ...selection(),
      briefRequestId: brief.requestId,
      generation: 0,
      state: "outdated",
    };

    expect(await pending).toEqual(retired);
    expect(await owner.brief(selection())).toEqual({
      requestId: brief.requestId,
      state: "outdated",
    });
    expect(await owner.conversation(brief.requestId)).toEqual(retired);
    expect(
      await owner.changeConversation(brief.requestId, question("Show energy"))
    ).toEqual(retired);
    await setSharing(owner, true);
    expect(await owner.conversation(brief.requestId)).toEqual(retired);
    expect((await provider.read()).followUps).toBe(1);
    expect(
      await harness.sql("SELECT count(*) FROM companion_conversation_question")
    ).toBe("0");
    expect(
      await harness.sql(
        `SELECT count(*) FROM companion_inference_attempt WHERE request_id = '${ask.requestId}' AND state = 'retired' AND result IS NULL`
      )
    ).toBe("1");
  } finally {
    await harness.close();
  }
});

test("refresh replaces outdated context once and excludes corrected or removed sources", async () => {
  const harness = await startHarness({
    inferenceAccountLimit: 12,
    inferenceFixture: true,
    localSyntheticCompanion: true,
  });

  try {
    const { client } = await account(harness);
    const day = selection();
    const provider = control(harness);
    await setSharing(client, true);
    await checkIn(client, day);

    const original = await client.generateBrief(
      (await preview(client, day)).request
    );

    assert.equal(original.state, "ready");

    const saved = await client.changeConversation(
      original.requestId,
      question("Show energy")
    );

    expect(saved).toMatchObject({
      exchanges: [
        { observations: [{ kind: "energy", value: 4 }], state: "answered" },
      ],
    });

    await provider.mode("hold");

    const pending = client.changeConversation(
      original.requestId,
      question("Show the evidence")
    );

    await waitFor(async () => (await provider.read()).followUps === 2);
    await client.submit({
      calendarDate: day.date,
      energy: 1,
      expectedDayRevision: 1,
      expectedSettingsRevision: 1,
      kind: "edit_check_in",
      mood: 2,
      note: "Private revised synthetic text",
      requestId: randomUUID(),
    });
    expect(await client.brief(day)).toEqual({
      requestId: original.requestId,
      state: "outdated",
    });

    const retired = {
      ...day,
      briefRequestId: original.requestId,
      generation: 0,
      state: "outdated",
    };

    expect(await client.conversation(original.requestId)).toEqual(retired);
    await provider.mode("normal");
    expect(await pending).toEqual(retired);

    const { context, request } = await preview(client, day);
    assert.notEqual(context.revision, original.contextRevision);
    const refreshed = await client.generateBrief(request);
    assert.equal(refreshed.state, "ready");
    expect(refreshed).toMatchObject({
      observations: [
        { kind: "energy", value: 1 },
        { kind: "mood", value: 2 },
      ],
      replacesRequestId: original.requestId,
    });
    expect(await client.generateBrief(request)).toEqual(refreshed);
    expect(
      await client.generateBrief({ ...request, requestId: randomUUID() })
    ).toEqual(refreshed);
    expect(await client.brief(day)).toEqual(refreshed);
    expect((await provider.read()).calls).toBe(2);
    expect(
      await harness.sql(
        `SELECT count(*) FROM companion_conversation_question WHERE brief_request_id = '${original.requestId}'`
      )
    ).toBe("0");
    expect(
      await client.changeConversation(
        original.requestId,
        question("Show energy")
      )
    ).toEqual(retired);
    expect(
      await client.changeConversation(
        refreshed.requestId,
        question("Show energy")
      )
    ).toMatchObject({
      exchanges: [
        { observations: [{ kind: "energy", value: 1 }], state: "answered" },
      ],
    });
    expect((await provider.read()).lastFollowUp).toMatchObject({
      context,
      question: "Show energy",
    });

    await provider.mode("hold");

    const deleting = client.changeConversation(
      refreshed.requestId,
      question("Show mood")
    );

    await waitFor(async () => (await provider.read()).followUps === 4);
    await client.submit({
      calendarDate: day.date,
      expectedDayRevision: 2,
      kind: "delete_check_in",
      requestId: randomUUID(),
    });
    await provider.mode("normal");
    expect(await deleting).toMatchObject({
      briefRequestId: refreshed.requestId,
      state: "outdated",
    });
    const empty = await preview(client, day);
    const replacement = await client.generateBrief(empty.request);
    assert.equal(replacement.state, "insufficient");
    expect(replacement.replacesRequestId).toBe(refreshed.requestId);
    expect(
      await client.changeConversation(
        replacement.requestId,
        question("Show energy")
      )
    ).toMatchObject({
      exchanges: [{ state: "insufficient" }],
    });
    expect((await provider.read()).lastFollowUp).toEqual({
      brief: { kind: "insufficient" },
      context: empty.context,
      question: "Show energy",
    });

    for (const [revision, granted] of [
      [1, false],
      [2, true],
    ] as const) {
      await client.submit({
        expectedSettingsRevision: revision,
        focus: null,
        kind: "settings",
        requestId: randomUUID(),
        storage: {
          granted,
          wordingVersion: healthStoragePurpose.wordingVersion,
        },
      });
      expect(await client.brief(day)).toEqual({
        requestId: replacement.requestId,
        state: "outdated",
      });
      expect(await client.conversation(replacement.requestId)).toMatchObject({
        state: "outdated",
      });
    }

    expect(
      await harness.sql("SELECT count(*) FROM companion_conversation_question")
    ).toBe("0");

    const allocated = await harness.sql(
      "SELECT allocated_units FROM companion_inference_budget"
    );

    await harness.sql(
      `DELETE FROM gloups_account WHERE id = (SELECT account_id FROM companion_inference_attempt WHERE request_id = '${replacement.requestId}')`
    );
    expect(
      await harness.sql("SELECT count(*) FROM companion_inference_attempt")
    ).toBe("0");
    expect(
      await harness.sql(
        "SELECT allocated_units FROM companion_inference_budget"
      )
    ).toBe(allocated);
  } finally {
    await harness.close();
  }
});
