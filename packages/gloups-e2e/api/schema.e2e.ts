import assert from "node:assert/strict";

import { startHarness } from "@e2e/api/harness";
import { accountViewSchema, apiErrorSchema } from "@gloups/shared/contracts";
import { afterAll, beforeAll, describe, expect, test } from "e2e";

describe(
  "native Nest Standard Schema HTTP boundaries",
  { serial: true },
  () => {
    type Harness = Awaited<ReturnType<typeof startHarness>>;

    let harness: Harness | undefined;

    const fixture = () => {
      assert.ok(harness, "The schema boundary fixture must be running");

      return harness;
    };

    beforeAll(async () => {
      harness = await startHarness({ schemas: true });
    });
    afterAll(async () => {
      await harness?.close();
    });

    test("global native parameter validation uses the shared strict query contract", async () => {
      const { url } = fixture();
      const accepted = await fetch(`${url}/__fixture/schema/query`);
      expect(accepted.status).toBe(200);
      expect(await accepted.json()).toEqual({ accepted: true, query: {} });

      for (const query of [
        "accountId=synthetic-owner",
        "accountId=first&accountId=second",
        "userId=synthetic-owner",
      ]) {
        const rejected = await fetch(`${url}/__fixture/schema/query?${query}`);
        expect(rejected.status).toBe(400);
        expect(
          expect(await rejected.json()).toMatchSchema(apiErrorSchema).error.code
        ).toBe("INVALID_REQUEST");
      }
    });

    test("native guard validation rejects queries before the admission command", async () => {
      const { url } = fixture();
      const before = await fetch(`${url}/__fixture/schema/admissions`);
      const countBefore = await before.json();

      for (const query of [
        "accountId=synthetic-owner",
        "accountId=first&accountId=second",
        "userId=synthetic-owner",
        "constructor=synthetic-owner",
        "prototype=synthetic-owner",
        "__proto__=synthetic-owner",
      ]) {
        const rejected = await fetch(`${url}/api/me?${query}`);
        expect(rejected.status).toBe(400);
        expect(
          expect(await rejected.json()).toMatchSchema(apiErrorSchema).error.code
        ).toBe("INVALID_REQUEST");
      }

      const after = await fetch(`${url}/__fixture/schema/admissions`);
      expect(await after.json()).toEqual(countBefore);
    });

    test("the native serializer accepts the real account controller's contract", async () => {
      const response = await fetch(`${fixture().url}/api/me`);
      expect(response.status).toBe(200);

      const account = expect(await response.json()).toMatchSchema(
        accountViewSchema
      );

      expect(account.user.email).toBe("schema@example.test");
      expect(account.user.name).toBe("Schema boundary");
    });

    test("malformed account outputs fail closed as sanitized service errors", async () => {
      for (const mode of [
        "null",
        "undefined",
        "string",
        "number",
        "empty-array",
        "account-array",
        "stream",
        "extra-field",
        "extra-account-field",
        "extra-user-field",
        "invalid-field",
      ]) {
        const response = await fetch(`${fixture().url}/api/me`, {
          headers: { "x-synthetic-response": mode },
        });

        expect(response.status, mode).toBe(503);
        const text = await response.text();
        expect(text.includes("synthetic-private-response-value"), mode).toBe(
          false
        );
        expect(text.includes("issues"), mode).toBe(false);
        expect(
          expect(JSON.parse(text)).toMatchSchema(apiErrorSchema).error.code,
          mode
        ).toBe("SERVICE_UNAVAILABLE");
      }

      const recovered = await fetch(`${fixture().url}/api/me`);
      expect(recovered.status).toBe(200);
      expect(await recovered.json()).toMatchSchema(accountViewSchema);
    });
  }
);
