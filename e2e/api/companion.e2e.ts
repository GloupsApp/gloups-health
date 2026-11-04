import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { startHarness } from "@e2e/api/harness";
import {
  apiErrorSchema,
  companionDayViewSchema,
  healthStoragePurpose,
} from "@gloups/contracts";
import type { CompanionCommand } from "@gloups/contracts";
import {
  createAccountClient,
  createCompanionClient,
} from "@gloups/contracts/client";
import { afterAll, beforeAll, describe, expect, test } from "e2e";

type SettingsCommand = Extract<CompanionCommand, { kind: "settings" }>;

type Harness = Awaited<ReturnType<typeof startHarness>>;

const cookieFrom = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

const settingsCommand = ({
  revision,
  granted,
  focus = null,
}: {
  revision: number;
  granted: boolean;
  focus?: SettingsCommand["focus"];
}): SettingsCommand => ({
  expectedSettingsRevision: revision,
  focus,
  kind: "settings",
  requestId: randomUUID(),
  storage: { granted, wordingVersion: healthStoragePurpose.wordingVersion },
});

describe(
  "admitted companion policy and command lifecycle",
  { serial: true },
  () => {
    let harness: Harness | undefined;
    let aliceCookie = "";
    let bobCookie = "";
    let accountId = "";
    let grantCommand: SettingsCommand | undefined;
    const password = `Synthetic-${randomUUID()}`;

    const alice = {
      email: `${randomUUID()}@example.test`,
      name: "Synthetic Alice",
      password,
    };

    const bob = {
      email: `${randomUUID()}@example.test`,
      name: "Synthetic Bob",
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
      expect((await fetch(message.url, { redirect: "manual" })).status).toBe(
        302
      );
      const response = await auth("sign-in/email", input);
      expect(response.status).toBe(200);

      return cookieFrom(response);
    };

    const client = () =>
      createCompanionClient(fixture().url, () => Promise.resolve(aliceCookie));

    const otherClient = () =>
      createCompanionClient(fixture().url, () => Promise.resolve(bobCookie));

    const rawCommand = (body: string, cookie = aliceCookie) =>
      fetch(`${fixture().url}/api/companion/commands`, {
        body,
        headers: { "content-type": "application/json", cookie },
        method: "POST",
      });

    beforeAll(async () => {
      harness = await startHarness({ localSyntheticCompanion: true });
      aliceCookie = await register(alice);
      bobCookie = await register(bob);
    });
    afterAll(async () => {
      await harness?.close();
    });

    test("additive companion migration preserves existing identities and account rows", async () => {
      const database = "companion_upgrade";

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
        await apply("0000_stiff_morbius.sql");
        await apply("0001_rate_limit_audit_timestamps.sql");
        await apply("0002_futuristic_rattler.sql");
        await apply("0003_workable_polaris.sql");
        await fixture().sql(
          "INSERT INTO auth_user (id, email, name) VALUES ('existing-companion-identity', 'upgrade@example.test', 'Synthetic upgrade'); INSERT INTO gloups_account (id, identity_id) VALUES ('11111111-1111-4111-8111-111111111111', 'existing-companion-identity');",
          database
        );
        await apply("0004_adorable_deadpool.sql");
        expect(
          await fixture().sql(
            "SELECT count(*) FROM gloups_account WHERE identity_id = 'existing-companion-identity'",
            database
          )
        ).toBe("1");
        await fixture().sql(
          "INSERT INTO companion_settings (account_id, decided_at, revision, storage_granted, wording_version) VALUES ('11111111-1111-4111-8111-111111111111', now(), 1, false, 'health-storage-v1')",
          database
        );
        await apply("0016_synthetic_inference_budget.sql");
        await fixture().sql(
          `INSERT INTO companion_inference_attempt
            (account_id, budget_day, context_revision, created_at, date, operation, permission_generation, request_id, reserved_units, result, settled_units, state, time_zone)
            VALUES ('11111111-1111-4111-8111-111111111111', current_date, repeat('a', 64), now(), current_date, 'brief', 1, '22222222-2222-4222-8222-222222222222', 3, '{"kind":"insufficient"}', 1, 'completed', 'Etc/UTC')`,
          database
        );
        await apply("0017_synthetic_conversations.sql");
        await fixture().sql(
          `INSERT INTO companion_conversation (account_id, brief_request_id, generation)
            VALUES ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', 0)`,
          database
        );
        await apply("0018_brief_replacements.sql");
        expect(
          await fixture().sql(
            "SELECT count(*) FROM companion_inference_attempt WHERE replaces_request_id IS NULL",
            database
          )
        ).toBe("1");
        expect(
          await fixture().sql(
            "SELECT attempt.result ->> 'kind' FROM companion_conversation AS conversation JOIN companion_inference_attempt AS attempt ON attempt.account_id = conversation.account_id AND attempt.request_id = conversation.brief_request_id",
            database
          )
        ).toBe("insufficient");
        expect(
          await fixture().sql(
            "SELECT revision FROM companion_settings",
            database
          )
        ).toBe("1");
        expect(
          await fixture().sql(
            "SELECT allocated_units FROM companion_inference_budget",
            database
          )
        ).toBe("0");
        expect(
          await fixture().sql(
            "SELECT paused FROM companion_inference_control",
            database
          )
        ).toBe("f");
      } finally {
        await fixture().sql(`DROP DATABASE IF EXISTS ${database}`);
      }
    });

    test("companion reads require admission and reject query injection before provisioning", async () => {
      const anonymous = await fetch(`${fixture().url}/api/companion/settings`);
      expect(anonymous.status).toBe(401);

      const malformed = await fetch(
        `${fixture().url}/api/companion/settings?owner=forbidden`,
        { headers: { cookie: aliceCookie } }
      );

      expect(malformed.status).toBe(400);
      expect(await fixture().sql("SELECT count(*) FROM gloups_account")).toBe(
        "0"
      );
      expect(await client().settings()).toEqual({
        focus: null,
        revision: 0,
        storage: null,
      });
      expect(await otherClient().settings()).toEqual({
        focus: null,
        revision: 0,
        storage: null,
      });

      const account = await createAccountClient(fixture().url, () =>
        Promise.resolve(aliceCookie)
      ).current();

      accountId = account.account.id;
    });

    test("strict product JSON rejects owners, stale wording, malformed bodies and invalid selectors", async () => {
      const input = settingsCommand({ granted: false, revision: 0 });

      const owner = await rawCommand(
        JSON.stringify({ ...input, owner: accountId })
      );

      const oldWording = await rawCommand(
        JSON.stringify({
          ...input,
          storage: { granted: true, wordingVersion: "old" },
        })
      );

      const malformed = await fetch(`${fixture().url}/api/companion/commands`, {
        body: "{",
        headers: { "content-type": "application/json", cookie: aliceCookie },
        method: "POST",
      });

      const oversized = await rawCommand(
        JSON.stringify({ ...input, note: "a".repeat(5000) })
      );

      expect(owner.status).toBe(400);
      expect(oldWording.status).toBe(400);
      expect(malformed.status).toBe(400);
      expect(oversized.status).toBe(413);

      const impossibleDate = await fetch(
        `${fixture().url}/api/companion/days/2026-02-30`,
        { headers: { cookie: aliceCookie } }
      );

      const badCommandId = await fetch(
        `${fixture().url}/api/companion/commands/not-a-uuid`,
        { headers: { cookie: aliceCookie } }
      );

      expect(impossibleDate.status).toBe(400);
      expect(badCommandId.status).toBe(400);
      expect(
        await fixture().sql("SELECT count(*) FROM companion_settings")
      ).toBe("0");
    });

    test("skip and decline persist an explicit purpose decision while leaving the account usable", async () => {
      const result = await client().submit(
        settingsCommand({ granted: false, revision: 0 })
      );

      expect(result.appliedRevision).toBe(1);
      expect(result.settings.focus).toBe(null);
      expect(result.settings.storage?.granted).toBe(false);
      expect(result.settings.storage?.purpose).toBe(
        healthStoragePurpose.purpose
      );
      expect(result.settings.storage?.wordingVersion).toBe(
        healthStoragePurpose.wordingVersion
      );
      expect(result.settings.storage?.decidedAt).toMatch(
        /^\d{4}-\d{2}-\d{2}T/u
      );

      const account = await createAccountClient(fixture().url, () =>
        Promise.resolve(aliceCookie)
      ).current();

      expect(account.account.id).toBe(accountId);
      const day = await client().day("2028-02-29");
      expect(day.day).toEqual({
        date: "2028-02-29",
        retained: false,
        revision: 0,
        state: "restricted",
      });
      expect(await otherClient().settings()).toEqual({
        focus: null,
        revision: 0,
        storage: null,
      });
      expect(
        await fixture().sql("SELECT count(*) FROM companion_purpose_decision")
      ).toBe("1");
    });

    test("grant and focus changes advance context without rewriting accepted purpose decisions", async () => {
      grantCommand = settingsCommand({
        focus: "sleep_consistency",
        granted: true,
        revision: 1,
      });
      const accepted = await client().submit(grantCommand);

      const changed = await client().submit(
        settingsCommand({
          focus: "understanding_meals",
          granted: true,
          revision: 2,
        })
      );

      expect(accepted.settings.revision).toBe(2);
      expect(accepted.settings.focus).toBe("sleep_consistency");
      expect(changed.settings.revision).toBe(3);
      expect(changed.settings.focus).toBe("understanding_meals");
      expect((await client().day("2099-07-21")).day.state).toBe("empty");
      expect(
        await fixture().sql(
          `SELECT string_agg(revision || ':' || granted, ',' ORDER BY revision) FROM companion_purpose_decision WHERE account_id = '${accountId}'`
        )
      ).toBe("1:false,2:true,3:true");
    });

    test("a lost settings response reconciles and retries the same committed request", async () => {
      const command = settingsCommand({
        focus: "understanding_meals",
        granted: false,
        revision: 3,
      });

      let drop = true;

      const interrupted = createCompanionClient(
        fixture().url,
        () => Promise.resolve(aliceCookie),
        {
          fetch: async (input, init) => {
            const response = await fetch(input, init);

            if (drop) {
              drop = false;
              throw new TypeError("Synthetic lost response");
            }

            return response;
          },
        }
      );

      await assert.rejects(interrupted.submit(command));
      const receipt = await client().result(command.requestId);
      expect(receipt.appliedRevision).toBe(4);
      expect(receipt.settings.storage?.granted).toBe(false);
      expect(await client().submit(command)).toEqual(receipt);
      expect(
        await fixture().sql("SELECT count(*) FROM companion_command_receipt")
      ).toBe("4");
    });

    test("concurrent duplicates converge and changed or stale commands cannot overwrite current policy", async () => {
      const command = settingsCommand({
        focus: "everyday_movement",
        granted: false,
        revision: 4,
      });

      const results = await Promise.all([
        client().submit(command),
        client().submit(command),
      ]);

      expect(results[0]).toEqual(results[1]);
      expect(results[0]?.appliedRevision).toBe(5);
      await assert.rejects(client().submit({ ...command, focus: null }), {
        code: "COMMAND_CONFLICT",
        status: 409,
      });
      await assert.rejects(
        client().submit(settingsCommand({ granted: true, revision: 4 })),
        { code: "REVISION_CONFLICT", status: 409 }
      );
      expect(
        await fixture().sql("SELECT count(*) FROM companion_purpose_decision")
      ).toBe("5");
    });

    test("old receipts and replays expose current withdrawn policy and account isolation", async () => {
      assert.ok(grantCommand);
      const replay = await client().submit(grantCommand);
      expect(replay.appliedRevision).toBe(2);
      expect(replay.settings.revision).toBe(5);
      expect(replay.settings.storage?.granted).toBe(false);
      expect(await client().result(grantCommand.requestId)).toEqual(replay);
      expect((await client().day("2099-07-21")).day.state).toBe("restricted");
      await assert.rejects(otherClient().result(grantCommand.requestId), {
        code: "NOT_FOUND",
        status: 404,
      });

      const own = await otherClient().submit({
        ...settingsCommand({ granted: false, revision: 0 }),
        requestId: grantCommand.requestId,
      });

      expect(own.settings.revision).toBe(1);
      expect((await client().settings()).revision).toBe(5);

      const rejected = await rawCommand(
        JSON.stringify({
          ...settingsCommand({ granted: true, revision: 1 }),
          accountId,
        }),
        bobCookie
      );

      expect(rejected.status).toBe(400);
      expect(apiErrorSchema.parse(await rejected.json()).error.code).toBe(
        "INVALID_REQUEST"
      );
    });

    test("settings survive API and database restart and a new authenticated session", async () => {
      await fixture().restartDatabase();
      await fixture().restartApi();
      const response = await auth("sign-in/email", alice);
      expect(response.status).toBe(200);
      aliceCookie = cookieFrom(response);
      const settings = await client().settings();
      expect(settings.revision).toBe(5);
      expect(settings.focus).toBe("everyday_movement");
      expect(settings.storage?.granted).toBe(false);
      expect(
        companionDayViewSchema.parse(await client().day("2099-07-21")).day.state
      ).toBe("restricted");
      const metrics = await fetch(`${fixture().metricsUrl}/metrics`);
      const output = `${fixture().diagnostics()}${await metrics.text()}`;
      expect(output.includes(accountId)).toBe(false);
      expect(output.includes("2099-07-21")).toBe(false);
    });

    test("synthetic processing permission is scoped, versioned, and independent of storage", async () => {
      const owner = client();
      const other = otherClient();
      const initial = await owner.sharing();
      assert.equal(initial.state, "undecided");
      expect(await other.sharing()).toEqual(initial);
      const storage = await owner.settings();

      const sharing = {
        expectedGeneration: 0,
        granted: true,
        policyKey: initial.policy.key,
        requestId: randomUUID(),
      };

      await assert.rejects(
        owner.changeSharing({ ...sharing, policyKey: "another-provider" }),
        { code: "REVISION_CONFLICT" }
      );
      const granted = await owner.changeSharing(sharing);
      expect(granted).toMatchObject({ generation: 1, state: "granted" });
      expect(await owner.changeSharing(sharing)).toEqual(granted);
      expect(await owner.settings()).toEqual(storage);
      expect(await other.sharing()).toEqual(initial);

      await assert.rejects(
        owner.changeSharing({ ...sharing, granted: false }),
        {
          code: "COMMAND_CONFLICT",
        }
      );

      const withdrawn = await owner.changeSharing({
        ...sharing,
        expectedGeneration: 1,
        granted: false,
        requestId: randomUUID(),
      });

      expect(withdrawn).toMatchObject({ generation: 2, state: "declined" });
      expect(await owner.changeSharing(sharing)).toEqual(withdrawn);
      await assert.rejects(
        owner.changeSharing({
          ...sharing,
          expectedGeneration: 1,
          requestId: randomUUID(),
        }),
        { code: "REVISION_CONFLICT" }
      );
      expect(
        await fixture().sql("SELECT count(*) FROM companion_sharing_decision")
      ).toBe("2");

      await fixture().sql(
        "UPDATE companion_sharing_decision SET policy_key = 'retired-synthetic-scope' WHERE generation = 2"
      );
      expect(await owner.sharing()).toMatchObject({
        generation: 2,
        state: "renewal_required",
      });

      const renewed = await owner.changeSharing({
        ...sharing,
        expectedGeneration: 2,
        requestId: randomUUID(),
      });

      expect(renewed).toMatchObject({ generation: 3, state: "granted" });
      expect(await owner.settings()).toEqual(storage);
      expect(await other.sharing()).toEqual(initial);
      const metrics = await fetch(`${fixture().metricsUrl}/metrics`);
      const diagnostics = fixture().diagnostics() + (await metrics.text());
      assert.doesNotMatch(
        diagnostics,
        /retired-synthetic-scope|gloups_synthetic:daily_companion/u
      );
    });
  }
);
