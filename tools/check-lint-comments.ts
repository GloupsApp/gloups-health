import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

import { findLintCommentSuppressions } from "./lint-comments.ts";

const inventory = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  { encoding: "utf-8" }
);

const files = new Set(inventory.split("\0"));
const authoredExtension = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const violations: string[] = [];

for (const file of files) {
  if (
    !authoredExtension.test(file) ||
    file.startsWith("packages/contracts/generated/") ||
    !existsSync(file)
  ) {
    continue;
  }

  const text = readFileSync(file, "utf-8");

  for (const suppression of findLintCommentSuppressions(file, text)) {
    violations.push(
      `${file}:${suppression.line}:${suppression.column}: Inline lint suppression ${suppression.directive} is forbidden.`
    );
  }
}

if (violations.length > 0) {
  process.stderr.write(`${violations.toSorted().join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(
    "Authored JavaScript and TypeScript contain no inline lint suppressions.\n"
  );
}
