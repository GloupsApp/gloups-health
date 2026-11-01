import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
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

const configuredCli = process.env["SENTRY_CLI_JS"];

const cli = (() => {
  if (configuredCli) {
    return z
      .string()
      .refine(
        (value) =>
          path.isAbsolute(value) &&
          /\.[cm]?js$/u.test(value) &&
          existsSync(value) &&
          statSync(value).isFile(),
        "SENTRY_CLI_JS must point to an existing absolute JavaScript CLI file"
      )
      .parse(configuredCli);
  }

  const appRequire = createRequire(import.meta.url);

  const sdkRequire = createRequire(
    appRequire.resolve("@sentry/react-native/package.json")
  );

  return path.resolve(
    path.dirname(sdkRequire.resolve("@sentry/cli/package.json")),
    "bin/sentry-cli"
  );
})();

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

let proguardUuid: string | undefined;

if (existsSync(path.resolve(root, "mapping.txt"))) {
  const scratch = mkdtempSync(path.resolve(tmpdir(), "gloups-proguard-"));

  try {
    const uuid = /io\.sentry\.ProguardUuids\s*=\s*(?<uuid>[\da-f-]+)/iu;

    const expected = z
      .uuid()
      .parse(
        readFileSync(
          path.resolve(root, "sentry-debug-meta.properties"),
          "utf-8"
        ).match(uuid)?.groups?.["uuid"]
      );

    // Match the pinned Sentry Gradle 6.24.0 contentHash and Java nameUUIDFromBytes.
    const mapping = readFileSync(path.resolve(root, "mapping.txt"));

    const r8Hash = mapping
      .toString("utf-8")
      .split(/\r?\n/u, 21)
      .map((line) => line.split("# pg_map_hash: SHA-256 ")[1])
      .find((value) => value?.trim());

    const contentHash = r8Hash
      ? z
          .string()
          .regex(/^[\da-f]{64}$/iu)
          .parse(r8Hash)
      : createHash("md5").update(mapping).digest("hex");

    const digest = createHash("md5").update(contentHash).digest();
    digest.writeUInt8((digest.readUInt8(6) % 16) + 0x30, 6);
    digest.writeUInt8((digest.readUInt8(8) % 64) + 0x80, 8);
    const hex = digest.toString("hex");

    const derived = [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join("-");

    if (derived !== expected) {
      throw new Error(
        "R8 artifact does not match the UUID embedded by the pinned Gradle plugin"
      );
    }

    const generated = path.resolve(scratch, "computed.properties");
    run([
      "upload-proguard",
      "--uuid",
      expected,
      "--no-upload",
      "--write-properties",
      generated,
      path.resolve(root, "mapping.txt"),
    ]);

    const actual = readFileSync(generated, "utf-8").match(uuid)?.groups?.[
      "uuid"
    ];

    if (expected !== actual) {
      throw new Error(
        "R8 artifact UUID does not match the UUID embedded in the app"
      );
    }

    proguardUuid = expected;
  } finally {
    rmSync(scratch, { force: true, recursive: true });
  }
}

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

if (proguardUuid) {
  run([
    "upload-proguard",
    "--uuid",
    proguardUuid,
    "--require-one",
    path.resolve(root, "mapping.txt"),
  ]);
}
