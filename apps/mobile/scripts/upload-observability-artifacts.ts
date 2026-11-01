import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

import { z } from "zod";

const root = path.resolve(z.string().min(1).parse(process.argv[2]));

const manifest = z
  .strictObject({
    platform: z.enum(["ios", "android"]),
    release: z.string().regex(/^[\w.+-]{1,64}$/u),
    schemaVersion: z.literal(1),
  })
  .parse(
    JSON.parse(readFileSync(path.resolve(root, "manifest.json"), "utf-8"))
  );

const uploadUrl = new URL(z.string().min(1).parse(process.env["SENTRY_URL"]));
const local = ["127.0.0.1", "localhost", "[::1]"].includes(uploadUrl.hostname);

if (
  (uploadUrl.protocol !== "https:" &&
    !(local && uploadUrl.protocol === "http:")) ||
  uploadUrl.username ||
  uploadUrl.password ||
  uploadUrl.search ||
  uploadUrl.hash
) {
  throw new Error(
    "The private artifact endpoint must use HTTPS or an SSH-forwarded loopback URL"
  );
}

z.string().min(1).parse(process.env["SENTRY_AUTH_TOKEN"]);

z.string().min(1).parse(process.env["SENTRY_ORG"]);

z.string().min(1).parse(process.env["SENTRY_PROJECT"]);

const appRequire = createRequire(import.meta.url);

const sdkRequire = createRequire(
  appRequire.resolve("@sentry/react-native/package.json")
);

const cli = path.resolve(
  path.dirname(sdkRequire.resolve("@sentry/cli/package.json")),
  "bin/sentry-cli"
);

const run = (args: string[]) => {
  const result = spawnSync(process.execPath, [cli, ...args], {
    stdio: "inherit",
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error("Private observability artifact upload failed");
  }
};

const bundle =
  manifest.platform === "ios" ? "main.jsbundle" : "index.android.bundle";

const sourceMap = z
  .object({ debugId: z.uuid().optional(), debug_id: z.uuid().optional() })
  .parse(
    JSON.parse(readFileSync(path.resolve(root, `${bundle}.map`), "utf-8"))
  );

z.uuid().parse(sourceMap.debugId ?? sourceMap.debug_id);

run([
  "sourcemaps",
  "upload",
  "--debug-id-reference",
  "--no-rewrite",
  "--strict",
  "--url-prefix",
  "app:///",
  "--release",
  manifest.release,
  path.resolve(root, bundle),
  path.resolve(root, `${bundle}.map`),
]);

run([
  "debug-files",
  "upload",
  manifest.platform === "ios"
    ? path.resolve(root, "native-symbols")
    : path.resolve(root, "native-debug-symbols.zip"),
]);

if (existsSync(path.resolve(root, "mapping.txt"))) {
  const scratch = mkdtempSync(path.resolve(tmpdir(), "gloups-proguard-"));

  try {
    const generated = path.resolve(scratch, "computed.properties");
    run([
      "upload-proguard",
      "--no-upload",
      "--write-properties",
      generated,
      path.resolve(root, "mapping.txt"),
    ]);
    const uuid = /io\.sentry\.ProguardUuids\s*=\s*(?<uuid>[\da-f-]+)/iu;

    const expected = readFileSync(
      path.resolve(root, "sentry-debug-meta.properties"),
      "utf-8"
    ).match(uuid)?.groups?.["uuid"];

    const actual = readFileSync(generated, "utf-8").match(uuid)?.groups?.[
      "uuid"
    ];

    if (!expected || expected !== actual) {
      throw new Error(
        "R8 artifact UUID does not match the UUID embedded in the app"
      );
    }

    run([
      "upload-proguard",
      "--require-one",
      path.resolve(root, "mapping.txt"),
    ]);
  } finally {
    rmSync(scratch, { force: true, recursive: true });
  }
}
