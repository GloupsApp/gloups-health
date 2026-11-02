import { test } from "bun:test";
import assert from "node:assert/strict";
import nodePath from "node:path";

test("native factories honor application configuration and restore lifecycle hooks", () => {
  const result = Bun.spawnSync(
    [
      process.execPath,
      nodePath.resolve(import.meta.dirname, "fixtures/native-lifecycle.ts"),
    ],
    { stderr: "pipe", stdout: "pipe" }
  );

  assert.equal(result.exitCode, 0, new TextDecoder().decode(result.stderr));
});
