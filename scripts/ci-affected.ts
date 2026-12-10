// Decides whether a pull request's diff can reach a CI job's packages, so the
// job can skip its work when it can't.
//
// usage: bun scripts/ci-affected.ts <package-dir>...
//
// Writes to $GITHUB_OUTPUT, and prints why:
// - run: whether the diff reaches any of the given packages;
// - projects: the packages the diff reaches, or "all" when everything reruns.
// Everything reruns unless SELECTION is "true": skipping is only safe while a
// merge queue runs the full suite before anything reaches main.
import { appendFileSync } from "node:fs";

import { $, Glob } from "bun";

type Manifest = {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

const answer = (run: boolean, projects: string, why: string) => {
  console.log(`run=${run} projects=${projects}: ${why}`);
  const output = process.env.GITHUB_OUTPUT;
  if (output) appendFileSync(output, `run=${run}\nprojects=${projects}\n`);
};

// Each workspace package's directory, and who depends on it.
const nameByDir = new Map<string, string>();
const dependents = new Map<string, Set<string>>();
for await (const path of new Glob("packages/*/package.json").scan()) {
  const manifest = (await Bun.file(path).json()) as Manifest;
  nameByDir.set(path.split("/")[1] ?? "", manifest.name);
  const deps = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.peerDependencies,
  };
  for (const [name, version] of Object.entries(deps)) {
    if (!version.startsWith("workspace:")) continue;
    const set = dependents.get(name) ?? new Set<string>();
    set.add(manifest.name);
    dependents.set(name, set);
  }
}

// A typo in the workflow would otherwise skip a job forever.
const jobDirs = process.argv.slice(2);
const unknown = jobDirs.filter((dir) => !nameByDir.has(dir));
if (jobDirs.length === 0 || unknown.length > 0) {
  throw new Error(`not a workspace package: packages/${unknown.join(", ")}`);
}

const packageOf = (path: string) =>
  nameByDir.get(/^packages\/([^/]+)\//.exec(path)?.[1] ?? "");

if (process.env.SELECTION !== "true") {
  answer(true, "all", "selection is off, so every job runs in full");
} else {
  // On a pull request, CI checks out the merge commit: its first parent is the
  // base branch, so this diff is exactly what the pull request changes.
  const changed = (await $`git diff --name-only HEAD^1 HEAD`.text())
    .split("\n")
    .filter(Boolean);

  // Any path outside a workspace package (lockfile, root configs, workflows,
  // scripts, a packages/ folder with no package.json) can change how every
  // package builds, so it reruns everything.
  const outside = changed.filter((path) => packageOf(path) === undefined);

  if (outside.length > 0) {
    answer(true, "all", `changed outside the packages: ${outside.join(", ")}`);
  } else {
    // Every changed package, plus every package that depends on one of them.
    const reached = new Set<string>();
    const queue = changed.flatMap((path) => packageOf(path) ?? []);
    for (let name = queue.pop(); name; name = queue.pop()) {
      if (reached.has(name)) continue;
      reached.add(name);
      queue.push(...(dependents.get(name) ?? []));
    }

    const hit = jobDirs.filter((dir) => reached.has(nameByDir.get(dir) ?? ""));
    answer(
      hit.length > 0,
      [...reached].join(" "),
      hit.length > 0
        ? `the diff reaches ${hit.join(", ")}`
        : `the diff reaches none of ${jobDirs.join(", ")}`
    );
  }
}
