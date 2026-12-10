// Copies the end-to-end file times that main's latest successful CI run
// recorded into packages/gloups-server/test/timings.json, from which the
// server shards split the files. Commit the result like any other change.
//
// usage: bun scripts/e2e-timings.ts
//
// Each shard records only the files it ran, so the shards' records are
// disjoint and together cover the suite. Needs the GitHub CLI, signed in.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { $, Glob } from "bun";

const target = "packages/gloups-server/test/timings.json";
const run = (
  await $`gh run list --workflow CI --branch main --event push --status success --limit 1 --json databaseId --jq .[0].databaseId`.text()
).trim();
if (!run) throw new Error("No successful CI run on main to read times from.");

const directory = mkdtempSync(join(tmpdir(), "e2e-timings-"));
try {
  // Interpolated, so Bun's shell hands the pattern to gh instead of expanding
  // it against the working directory.
  const pattern = "e2e-timings-*";
  await $`gh run download ${run} --pattern ${pattern} --dir ${directory}`.quiet();
  const files: Record<string, number> = {};
  let shards = 0;
  for await (const path of new Glob("*/e2e-timings.json").scan(directory)) {
    const recorded = (await Bun.file(join(directory, path)).json()) as {
      files: Record<string, number>;
    };
    Object.assign(files, recorded.files);
    shards++;
  }
  if (shards === 0) throw new Error(`Run ${run} recorded no e2e times.`);
  const sorted = Object.fromEntries(
    Object.entries(files).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  );
  await Bun.write(
    target,
    `${JSON.stringify({ version: 1, files: sorted }, null, 2)}\n`
  );
  console.log(
    `${target}: ${Object.keys(sorted).length} files from ${shards} shards of run ${run}.`
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
