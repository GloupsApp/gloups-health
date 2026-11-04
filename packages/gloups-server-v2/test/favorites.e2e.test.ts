import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { brotliCompressSync, gzipSync } from "node:zlib";

import { PgClient } from "@effect/sql-pg";
import { favoriteSchema, foodSuggestionSchema } from "@mioum/contracts";
import { ConfigProvider, Effect, Layer, ManagedRuntime } from "effect";
import { HttpServer } from "effect/http";
import { OpenApi } from "effect/http-api";
import jwt from "jsonwebtoken";

import { AppApi } from "../api/Definitions/AppApi";
import { ServerLive } from "../src/app";

const databaseUrl = process.env.TEST_DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    "Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database."
  );
}

const secret = "synthetic-v2-test-secret";

const runtime = ManagedRuntime.make(
  ServerLive.pipe(
    Layer.provide(
      ConfigProvider.layer(
        ConfigProvider.fromEnvRecord({
          DATABASE_URL: databaseUrl,
          HOST: "127.0.0.1",
          JWT_SECRET: secret,
          PORT: "0",
        })
      )
    )
  )
);

const accountIds: string[] = [];
let origin: string;

const feta = {
  carbG: 1.6,
  fatG: 8.5,
  kcal: 105,
  name: "Feta",
  proteinG: 5.6,
  quantity: 40,
  unit: "g",
};

function issueToken(userId: string) {
  return jwt.sign({ sub: userId }, secret, {
    algorithm: "HS256",
    expiresIn: "15m",
  });
}

async function account() {
  const id = crypto.randomUUID();
  accountIds.push(id);
  await runtime.runPromise(
    PgClient.PgClient.use(
      (sql) =>
        sql`INSERT INTO "User" ("id", "installationId") VALUES (${id}, ${id})`
    )
  );

  return { id, token: issueToken(id) };
}

async function sourceMeal(userId: string) {
  const mealId = crypto.randomUUID();
  const itemId = crypto.randomUUID();
  const secondItemId = crypto.randomUUID();
  await runtime.runPromise(
    PgClient.PgClient.use((sql) =>
      sql.withTransaction(
        Effect.gen(function* () {
          yield* sql`
        INSERT INTO "Meal" ("id", "userId", "eatenAt", "mealType", "source", "title")
        VALUES (${mealId}, ${userId}, CURRENT_TIMESTAMP, 'LUNCH', 'MANUAL', 'Salade grecque')
      `;
          yield* sql`
        INSERT INTO "MealItem"
          ("id", "mealId", "position", "name", "quantity", "unit", "kcal", "proteinG", "carbG", "fatG")
        VALUES
          (${itemId}, ${mealId}, 0, ${feta.name}, ${feta.quantity}, ${feta.unit}, ${feta.kcal},
            ${feta.proteinG}, ${feta.carbG}, ${feta.fatG}),
          (${secondItemId}, ${mealId}, 1, 'Concombre', 120, 'g', 18, 0.8, 3.6, 0.1)
      `;
        })
      )
    )
  );

  return { itemId, mealId };
}

function call(path: string, token?: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);

  if (token) {
    headers.set("authorization", `Bearer ${token}`);
  }

  return fetch(origin + path, { ...init, headers });
}

function json(method: string, body: unknown) {
  return {
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
    method,
  };
}

describe("standalone Favorites API", () => {
  beforeAll(async () => {
    const { address } = await runtime.runPromise(HttpServer.HttpServer);

    if (address._tag === "UnixPathAddress") {
      throw new Error("Expected a TCP listener");
    }

    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    try {
      if (accountIds.length > 0) {
        await runtime.runPromise(
          PgClient.PgClient.use(
            (sql) => sql`DELETE FROM "User" WHERE "id" IN ${sql.in(accountIds)}`
          )
        );
      }
    } finally {
      await runtime.dispose();
    }
  });

  it("exposes health and describes the secured routes in OpenAPI", async () => {
    const response = await call("/health");
    expect(await response.json()).toEqual({ status: "ok" });
    const spec = OpenApi.fromApi(AppApi);
    expect(Object.keys(spec.paths).sort()).toEqual([
      "/favorites",
      "/favorites/{id}",
      "/favorites/{id}/used",
      "/foods",
      "/health",
    ]);
    expect(spec.paths["/favorites"]?.get?.security).toEqual([{ bearer: [] }]);
  });

  it("accepts the existing HS256 token contract and rejects missing, forged, expired, and deleted accounts", async () => {
    const { id, token } = await account();
    expect((await call("/favorites", token)).status).toBe(200);

    const cases = [
      { message: "missing_access_token", token: undefined },
      {
        message: "invalid_access_token",
        token: jwt.sign({ sub: id }, "wrong-key"),
      },
      {
        message: "invalid_access_token",
        token: jwt.sign({ sub: id }, secret, { expiresIn: -1 }),
      },
      {
        message: "user_no_longer_exists",
        token: issueToken(crypto.randomUUID()),
      },
    ];

    for (const denied of cases) {
      const response = await call("/favorites", denied.token);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: "Unauthorized",
        message: denied.message,
        statusCode: 401,
      });
    }
  });

  it("pins meals and foods, scopes queries to the account, and reads the first search term", async () => {
    const owner = await account();
    const other = await account();
    const source = await sourceMeal(owner.id);
    const foreign = await call("/favorites", other.token, json("POST", source));
    expect(foreign.status).toBe(404);
    expect(await foreign.json()).toMatchObject({ message: "meal_not_found" });

    const whole = await call(
      "/favorites",
      owner.token,
      json("POST", { mealId: source.mealId })
    );

    expect(whole.status).toBe(201);
    expect(favoriteSchema.parse(await whole.json())).toMatchObject({
      kind: "meal",
      totalKcal: 123,
    });
    const single = await call("/favorites", owner.token, json("POST", source));
    expect(single.status).toBe(201);
    const favorite = favoriteSchema.parse(await single.json());

    const suggestions = await call("/foods", owner.token);
    expect(
      foodSuggestionSchema.array().parse(await suggestions.json())
    ).toMatchObject([
      { favoriteId: favorite.id, name: "Feta" },
      { favoriteId: null, name: "Concombre" },
    ]);
    const filtered = await call("/foods?q=con&q=feta", owner.token);
    expect(
      foodSuggestionSchema.array().parse(await filtered.json())
    ).toMatchObject([{ name: "Concombre" }]);
    const otherFoods = await call("/foods", other.token);
    expect(await otherFoods.json()).toEqual([]);
  });

  it("applies independent patches and usage increments concurrently", async () => {
    const owner = await account();
    const other = await account();
    const { mealId } = await sourceMeal(owner.id);

    const response = await call(
      "/favorites",
      owner.token,
      json("POST", { mealId })
    );

    const favorite = favoriteSchema.parse(await response.json());
    const path = `/favorites/${favorite.id}`;
    const items = favorite.items.slice(0, 1);

    const [renamed, edited] = await Promise.all([
      call(path, owner.token, json("PATCH", { title: "Salade du soir" })),
      call(path, owner.token, json("PATCH", { items })),
    ]);

    expect(renamed.status).toBe(200);
    expect(edited.status).toBe(200);
    const listed = await call("/favorites", owner.token);
    expect(favoriteSchema.array().parse(await listed.json())).toMatchObject([
      { items, title: "Salade du soir", totalKcal: 105 },
    ]);

    const attempts = await Promise.all([
      call(`${path}/used`, owner.token, { method: "POST" }),
      call(`${path}/used`, owner.token, { method: "POST" }),
      call(`${path}/used`, other.token, { method: "POST" }),
    ]);

    expect(attempts.map((attempt) => attempt.status)).toEqual([204, 204, 404]);

    const uses = await runtime.runPromise(
      PgClient.PgClient.use(
        (sql) => sql`SELECT "uses" FROM "Favorite" WHERE "id" = ${favorite.id}`
      )
    );

    expect(uses).toEqual([{ uses: 2 }]);
    expect((await call(path, other.token, { method: "DELETE" })).status).toBe(
      404
    );
    const deleted = await call(path, owner.token, { method: "DELETE" });
    expect(deleted.status).toBe(204);
    expect(await deleted.text()).toBe("");
  });

  it("decodes Brotli requests and legacy snapshots with the existing error envelopes", async () => {
    const owner = await account();
    const source = await sourceMeal(owner.id);

    const pinned = await call("/favorites", owner.token, {
      body: new Uint8Array(brotliCompressSync(JSON.stringify(source))),
      headers: { "content-encoding": "br", "content-type": "application/json" },
      method: "POST",
    });

    expect(pinned.status).toBe(201);
    const favorite = favoriteSchema.parse(await pinned.json());
    await runtime.runPromise(
      PgClient.PgClient.use(
        (sql) =>
          sql`UPDATE "Favorite" SET "items" = ${sql.json([feta])} WHERE "id" = ${favorite.id}`
      )
    );
    const listed = await call("/favorites", owner.token);
    expect(await listed.json()).toMatchObject([
      {
        items: [
          { ...feta, alcoholG: 0, fiberG: 0, grams: null, hidden: false },
        ],
      },
    ]);

    const invalid = await call(
      `/favorites/${favorite.id}`,
      owner.token,
      json("PATCH", {})
    );

    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({
      error: "Bad Request",
      message: "invalid_body",
      statusCode: 400,
    });
  });

  it("rejects malformed JSON and caps both wire and inflated payloads", async () => {
    const owner = await account();
    const malformed = await call("/favorites", owner.token, {
      body: "{",
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(malformed.status).toBe(400);

    const oversized = " ".repeat(8 * 1024 * 1024 + 1);
    const plain = await call("/favorites", owner.token, {
      body: oversized,
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(plain.status).toBe(413);
    const compressed = await call("/favorites", owner.token, {
      body: new Uint8Array(gzipSync(oversized)),
      headers: {
        "content-encoding": "gzip",
        "content-type": "application/json",
      },
      method: "POST",
    });
    expect(compressed.status).toBe(413);
    expect(await compressed.json()).toEqual({
      message: "request entity too large",
      statusCode: 413,
    });
  });
});
