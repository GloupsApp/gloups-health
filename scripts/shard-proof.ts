// Proves that one CI shard ran exactly its part of a `bun test --shard` split,
// and that the parts of every shard together cover every test file. Each shard
// job runs it, so no job has to wait for the others to collect their reports.
//
// usage: bun scripts/shard-proof.ts <package-dir> <tests-dir> <timings.json> <index>/<count> <junit.xml> [<ignored-glob>...]
//
// The ignored globs are the ones the run gets as --path-ignore-patterns, from
// the package's directory.
//
// Bun sorts the test files by path and cuts them into contiguous runs of
// roughly equal recorded time; a file with no recorded time costs the median
// (src/runtime/cli/test/Timings.rs, `partition`, in Bun 1.4.4). This repeats
// that from the same committed timings, so every shard computes the same plan.
// If Bun changes how it splits, the shards stop matching the plan and this
// fails, rather than letting a file go unrun.
import { Glob } from "bun";

const [
  packageDir,
  testsDir,
  timingsPath,
  shardArg,
  junitPath,
  ...ignoredGlobs
] = process.argv.slice(2);
const shardMatch = /^(\d+)\/(\d+)$/.exec(shardArg ?? "");
if (!packageDir || !testsDir || !timingsPath || !shardMatch || !junitPath) {
  throw new Error(
    "usage: bun scripts/shard-proof.ts <package-dir> <tests-dir> <timings.json> <index>/<count> <junit.xml> [<ignored-glob>...]"
  );
}
const index = Number(shardMatch[1]);
const count = Number(shardMatch[2]);

// The names `bun test` treats as test files.
const testFile = new Glob(
  "**/*{.test,_test,.spec,_spec}.{js,jsx,ts,tsx,mjs,cjs,mts,cts}"
);
const ignored = ignoredGlobs.map((pattern) => new Glob(pattern));
const found: string[] = [];
for await (const path of testFile.scan({ cwd: `${packageDir}/${testsDir}` })) {
  const file = `${testsDir}/${path}`;
  if (path.split("/").includes("node_modules")) continue;
  if (ignored.some((glob) => glob.match(file))) continue;
  found.push(file);
}
// Byte order, as Bun sorts; the paths are ASCII.
const files = found.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));

// Bun rounds each recorded time to whole milliseconds when it reads them.
const recorded = new Map(
  Object.entries(
    (
      (await Bun.file(`${packageDir}/${timingsPath}`).json()) as {
        files: Record<string, number>;
      }
    ).files
  ).map(([file, ms]) => [file, Math.round(ms)])
);
const known = [...recorded.values()].toSorted((a, b) => a - b);
const median = known[Math.floor(known.length / 2)] ?? 0;
const costs = files.map((file) => Math.max(recorded.get(file) ?? median, 1));

// Bun's partition: each bin takes files while it stays under the average of
// what is left, keeps at least one file, and leaves one for each later bin.
const ranges: [number, number][] = [];
let remaining = costs.reduce((sum, cost) => sum + cost, 0);
let next = 0;
for (let bin = 0; bin < count; bin++) {
  const target = Math.floor(remaining / (count - bin));
  const lo = next;
  let load = 0;
  while (next < files.length) {
    const cost = costs[next] ?? 0;
    const fits =
      2 * load + cost <= 2 * target && files.length - next > count - 1 - bin;
    if (bin !== count - 1 && load !== 0 && !fits) break;
    load += cost;
    next++;
  }
  remaining -= load;
  ranges.push([lo, next]);
}

const plan = ranges.map(([lo, hi]) => files.slice(lo, hi));
for (const [shard, part] of plan.entries()) {
  const total = part.reduce(
    (sum, file) => sum + (recorded.get(file) ?? median),
    0
  );
  console.log(
    `shard ${shard + 1}/${count}: ${part.length} files, about ${Math.round(total / 1000)} s recorded`
  );
}

const failures: string[] = [];
const planned = plan.flat();
if (
  planned.length !== files.length ||
  new Set(planned).size !== files.length ||
  planned.some((file) => !files.includes(file))
) {
  failures.push("the shards' parts do not cover each test file exactly once");
}

const junit = await Bun.file(junitPath).text();
const ran = new Set(
  [...junit.matchAll(/<testsuite [^>]*\bfile="([^"]+)"/g)].map(
    (match) => match[1] ?? ""
  )
);
const mine = new Set(plan[index - 1] ?? []);
for (const file of mine) {
  if (!ran.has(file)) failures.push(`planned for this shard, not run: ${file}`);
}
for (const file of ran) {
  if (!mine.has(file)) failures.push(`run here, planned elsewhere: ${file}`);
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`::error::${failure}`);
  process.exit(1);
}
console.log(
  `Shard ${index}/${count} ran exactly its ${mine.size} of ${files.length} files, and the ${count} parts cover every file once.`
);
