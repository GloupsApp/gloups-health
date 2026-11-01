import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { findLintCommentSuppressions } from "./lint-comments.ts";

for (const engine of ["oxlint", "eslint"]) {
  for (const [variant, prefix, suffix] of [
    ["disable", "", "\nconst value = 1;"],
    ["disable-next-line", "", "\nconst value = 1;"],
    ["disable-line", "const value = 1; ", ""],
  ] as const) {
    for (const [open, close] of [
      ["//", ""],
      ["/*", " */"],
    ] as const) {
      test(`finds ${engine}-${variant} in a ${open} comment`, () => {
        const directive = `${engine}-${variant}`;

        const source = `${prefix}${open} ${directive} example/rule${close}${suffix}`;

        assert.deepEqual(findLintCommentSuppressions("fixture.ts", source), [
          { column: prefix.length + 1, directive, line: 1 },
        ]);
      });
    }
  }
}

test("finds comments in empty blocks, before EOF, and after a newline", () => {
  const source = [
    "function empty() { /* oxlint-disable example/rule */ }",
    "const value = 1; // eslint-disable-line example/rule",
    "// oxlint-disable-next-line example/rule",
  ].join("\r\n");

  assert.deepEqual(findLintCommentSuppressions("fixture.mts", source), [
    { column: 20, directive: "oxlint-disable", line: 1 },
    { column: 18, directive: "eslint-disable-line", line: 2 },
    { column: 1, directive: "oxlint-disable-next-line", line: 3 },
  ]);
});

test("a suppression cannot disable the suppression checker", () => {
  assert.equal(
    findLintCommentSuppressions(
      "checker.ts",
      "/* oxlint-disable no-inline-lint-suppression */\n// eslint-disable-next-line no-inline-lint-suppression"
    ).length,
    2
  );
});

test("strings, regex literals, template text, and explanatory prose are allowed", () => {
  const source = [
    'const single = "// oxlint-disable-next-line example/rule";',
    "const double = '/* eslint-disable example/rule */';",
    `const template = \`/* oxlint-disable */ \${'// eslint-disable-line'}\`;`,
    String.raw`const linePattern = /[// oxlint-disable-next-line]/;`,
    String.raw`const blockPattern = /[/* eslint-disable */]/;`,
    "// The phrase oxlint-disable-next-line describes a forbidden directive.",
    "/* Documentation mentions eslint-disable without applying it. */",
    "// eslint-disabled is an ordinary word.",
  ].join("\n");

  assert.deepEqual(findLintCommentSuppressions("fixture.js", source), []);
});

test("template substitutions retain their real comments", () => {
  const source = `const template = \`text \${/* oxlint-disable-next-line */ 1}\`;`;

  assert.deepEqual(findLintCommentSuppressions("fixture.ts", source), [
    { column: 26, directive: "oxlint-disable-next-line", line: 1 },
  ]);
});

test("JSX comments are checked while JSX text and attributes remain content", () => {
  const source = [
    'const view = <p title="/* oxlint-disable */">',
    "  // eslint-disable-next-line",
    "  /* oxlint-disable */",
    "  {/* eslint-disable-next-line example/rule */}",
    '  {"// oxlint-disable-line"}',
    "</p>;",
  ].join("\n");

  for (const file of ["fixture.tsx", "fixture.jsx"]) {
    assert.deepEqual(findLintCommentSuppressions(file, source), [
      { column: 4, directive: "eslint-disable-next-line", line: 4 },
    ]);
  }
});

const checker = fileURLToPath(
  new URL("check-lint-comments.ts", import.meta.url)
);

// Git hooks export repository pointers that must not escape into fixture repos.
const fixtureEnvironment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))
);

test("CLI checks tracked and untracked sources and reports their locations", (context) => {
  const root = mkdtempSync(nodePath.join(tmpdir(), "gloups-lint-comments-"));

  context.after(() => rmSync(root, { force: true, recursive: true }));
  execFileSync("git", ["init", "--quiet"], {
    cwd: root,
    env: fixtureEnvironment,
  });

  writeFileSync(nodePath.join(root, "tracked.ts"), "// oxlint-disable\n");
  writeFileSync(nodePath.join(root, "deleted.ts"), "// oxlint-disable\n");
  execFileSync("git", ["add", "tracked.ts", "deleted.ts"], {
    cwd: root,
    env: fixtureEnvironment,
  });
  unlinkSync(nodePath.join(root, "deleted.ts"));
  writeFileSync(
    nodePath.join(root, "untracked file.jsx"),
    "const view = <p>{/* eslint-disable-next-line */}</p>;\n"
  );

  const result = spawnSync(process.execPath, [checker], {
    cwd: root,
    encoding: "utf-8",
    env: fixtureEnvironment,
  });

  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.ok(result.stderr.includes("tracked.ts:1:1:"), result.stderr);
  assert.ok(result.stderr.includes("untracked file.jsx:1:18:"), result.stderr);
  assert.equal(result.stderr.split("\n").filter(Boolean).length, 2);
});

test("CLI skips generated contracts, ignored paths and non-source files", (context) => {
  const root = mkdtempSync(nodePath.join(tmpdir(), "gloups-lint-comments-"));

  context.after(() => rmSync(root, { force: true, recursive: true }));
  execFileSync("git", ["init", "--quiet"], {
    cwd: root,
    env: fixtureEnvironment,
  });
  mkdirSync(nodePath.join(root, "packages/contracts/generated"), {
    recursive: true,
  });
  mkdirSync(nodePath.join(root, "ignored"));
  writeFileSync(nodePath.join(root, ".gitignore"), "ignored/\n");
  writeFileSync(
    nodePath.join(root, "packages/contracts/generated/client.ts"),
    "/* eslint-disable */\n"
  );
  writeFileSync(
    nodePath.join(root, "ignored/source.ts"),
    "/* oxlint-disable */\n"
  );
  writeFileSync(nodePath.join(root, "notes.md"), "// oxlint-disable\n");
  writeFileSync(
    nodePath.join(root, "source.cjs"),
    'const directive = "// oxlint-disable";\n'
  );

  const result = spawnSync(process.execPath, [checker], {
    cwd: root,
    encoding: "utf-8",
    env: fixtureEnvironment,
  });

  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.stderr, "");
});
