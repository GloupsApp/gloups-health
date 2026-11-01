import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  readDevelopmentGraphOptions,
  writeDevelopmentGraph,
} from "@api/development-graph";

test("graph collection requires explicit development opt-in", () => {
  assert.equal(readDevelopmentGraphOptions({}), undefined);
  assert.equal(
    readDevelopmentGraphOptions({ NODE_ENV: "production" }),
    undefined
  );
  assert.deepEqual(
    readDevelopmentGraphOptions({ GLOUPS_NEST_GRAPH_EXPORT: "1" }),
    { exportOnly: false }
  );
  assert.deepEqual(
    readDevelopmentGraphOptions({
      GLOUPS_NEST_GRAPH_EXPORT: "1",
      GLOUPS_NEST_GRAPH_EXPORT_ONLY: "1",
      NODE_ENV: "development",
    }),
    { exportOnly: true }
  );

  for (const NODE_ENV of ["production", "test", "staging"]) {
    assert.throws(
      () =>
        readDevelopmentGraphOptions({
          GLOUPS_NEST_GRAPH_EXPORT: "1",
          NODE_ENV,
        }),
      /requires NODE_ENV=development/u
    );
  }

  assert.throws(
    () => readDevelopmentGraphOptions({ GLOUPS_NEST_GRAPH_EXPORT_ONLY: "1" }),
    /requires GLOUPS_NEST_GRAPH_EXPORT=1/u
  );
  assert.throws(
    () => readDevelopmentGraphOptions({ GLOUPS_NEST_GRAPH_EXPORT: "true" }),
    /must be 0 or 1/u
  );
});

test("partial exports preserve the complete graph and restrict file access", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "gloups-graph-"));

  try {
    const complete = JSON.stringify({ status: "complete" });
    const partial = JSON.stringify({ status: "partial" });
    const fullFile = await writeDevelopmentGraph(complete, false, directory);
    const partialFile = await writeDevelopmentGraph(partial, true, directory);

    assert.equal(await readFile(fullFile, "utf-8"), complete);
    assert.equal(await readFile(partialFile, "utf-8"), partial);

    const fullMode = await stat(fullFile);
    const partialMode = await stat(partialFile);

    assert.equal(fullMode.mode % 0o1000, 0o600);
    assert.equal(partialMode.mode % 0o1000, 0o600);

    await chmod(fullFile, 0o644);
    await writeDevelopmentGraph(complete, false, directory);

    const restoredMode = await stat(fullFile);

    assert.equal(restoredMode.mode % 0o1000, 0o600);
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});
