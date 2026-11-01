import { test } from "bun:test";
import assert from "node:assert/strict";
import nodePath from "node:path";

test("direct product analytics preserves anonymous wire events and existing telemetry", () => {
  const result = Bun.spawnSync(
    [
      process.execPath,
      nodePath.resolve(import.meta.dirname, "fixtures/product-analytics.ts"),
    ],
    { stderr: "pipe", stdout: "pipe", timeout: 10_000 }
  );

  assert.equal(result.exitCode, 0, new TextDecoder().decode(result.stderr));
}, 15_000);
