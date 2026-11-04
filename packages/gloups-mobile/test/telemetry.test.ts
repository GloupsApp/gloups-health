import { test } from "bun:test";
import assert from "node:assert/strict";

import {
  AccountApiError,
  createAccountClient,
} from "@gloups/shared/contracts/client";

test("account client preserves correlation", async () => {
  const requestId = "e2f729bf-2045-4b32-84d3-d154e565ab93";

  const client = createAccountClient(
    "https://api.example.test",
    () => Promise.resolve("synthetic-cookie"),
    {
      fetch: (input) => {
        const request = new Request(input);
        assert.equal(request.headers.get("Cookie"), "synthetic-cookie");

        return Promise.resolve(
          Response.json(
            { error: { code: "AUTH_REQUIRED", requestId } },
            {
              headers: { "content-type": "application/json" },
              status: 401,
            }
          )
        );
      },
    }
  );

  await assert.rejects(
    client.current(),
    (error) =>
      error instanceof AccountApiError &&
      error.requestId === requestId &&
      error.status === 401
  );
});
