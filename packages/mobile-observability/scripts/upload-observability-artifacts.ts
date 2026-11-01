#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";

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
    timeout: 180_000,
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

const nativeDirectory = z
  .string()
  .refine((value) => path.isAbsolute(value) && statSync(value).isDirectory())
  .parse(
    process.env["SENTRY_NATIVE_INPUT_DIR"] ??
      (manifest.platform === "ios"
        ? path.resolve(root, "native-symbols")
        : undefined)
  );

const nativeFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.resolve(directory, entry.name);

    if (entry.isSymbolicLink()) {
      throw new Error("Native symbol inputs cannot contain symlinks");
    }

    if (!entry.isDirectory() && !entry.isFile()) {
      throw new Error("Native symbol inputs must be regular files");
    }

    return entry.isDirectory() ? nativeFiles(file) : [file];
  });

const debugId = z
  .string()
  .regex(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}(?:-[\da-f]+)?$/iu);

const nativeDebugIds = new Set<string>();

for (const file of nativeFiles(nativeDirectory)) {
  const inspected = spawnSync(
    process.execPath,
    [cli, "debug-files", "check", "--json", file],
    { encoding: "utf-8", maxBuffer: 1_048_576, timeout: 15_000 }
  );

  if (inspected.error) {
    throw inspected.error;
  }

  if (inspected.status !== 0) {
    continue;
  }

  const information = z
    .object({
      is_usable: z.boolean(),
      variants: z.array(z.object({ debug_id: debugId })),
    })
    .parse(JSON.parse(inspected.stdout));

  if (information.is_usable) {
    for (const variant of information.variants) {
      nativeDebugIds.add(variant.debug_id.toLowerCase());
    }
  }
}

if (nativeDebugIds.size === 0) {
  throw new Error("No usable native debug identifiers were found");
}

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
  "--wait-for",
  "120",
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
  "--wait-for",
  "120",
  "--no-sources",
  ...[...nativeDebugIds].flatMap((identifier) => ["--id", identifier]),
  nativeDirectory,
]);

const expected = new Map(
  [...nativeDebugIds].map((identifier) => [identifier, "native"])
);

if (proguardUuid) {
  expected.set(proguardUuid.toLowerCase(), "proguard");
}

const normalizeDebugId = (value: string) =>
  value.toLowerCase().replaceAll("-", "");

const timeout = z.coerce
  .number()
  .int()
  .min(1000)
  .max(180_000)
  .parse(process.env["SENTRY_SYMBOL_VERIFY_TIMEOUT_MS"] ?? 120_000);

const deadline = Date.now() + timeout;

const endpoint = new URL(
  `api/0/projects/${encodeURIComponent(z.string().parse(process.env["SENTRY_ORG"]))}/${encodeURIComponent(z.string().parse(process.env["SENTRY_PROJECT"]))}/files/dsyms/`,
  uploadUrl
);

const boundedBody = async (response: Response): Promise<string> => {
  const chunks: Uint8Array[] = [];
  let size = 0;

  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;

    if (size > 1_048_576) {
      throw new Error("Private symbol response exceeded its size bound");
    }

    chunks.push(chunk);
  }

  return Buffer.concat(chunks).toString("utf-8");
};

if (proguardUuid) {
  const archive = z
    .string()
    .refine((value) => path.isAbsolute(value) && statSync(value).isFile())
    .parse(process.env["SENTRY_PROGUARD_ARCHIVE"]);

  if (statSync(archive).size > 32 * 1024 ** 2) {
    throw new Error("The legacy ProGuard archive exceeds its 32 MiB bound");
  }

  const form = new FormData();
  form.append("file", new Blob([readFileSync(archive)]), "proguard.zip");

  // GlitchTip supports its legacy ZIP endpoint; CLI 3.x always uses native-only chunk assembly.
  const response = await fetch(endpoint, {
    body: form,
    headers: { Authorization: `Bearer ${process.env["SENTRY_AUTH_TOKEN"]}` },
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(120_000),
  });

  if (!response.ok) {
    throw new Error(`ProGuard processing failed with HTTP ${response.status}`);
  }

  const processed = z
    .array(z.object({ debugId, symbolType: z.literal("proguard") }))
    .max(1)
    .parse(JSON.parse(await boundedBody(response)));

  if (processed[0]?.debugId.toLowerCase() !== proguardUuid.toLowerCase()) {
    throw new Error(
      "The server did not persist the exact embedded ProGuard UUID"
    );
  }
}

const persistedPage = async (
  missing: Map<string, string>,
  cursor?: string,
  page = 0
): Promise<Map<string, string>> => {
  if (page >= 32 || Date.now() >= deadline) {
    throw new Error("Persisted symbol verification exceeded its bounded scan");
  }

  const url = new URL(endpoint);
  url.searchParams.set("limit", "100");

  if (cursor) {
    url.searchParams.set("cursor", cursor);
  }

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${process.env["SENTRY_AUTH_TOKEN"]}` },
    redirect: "error",
    signal: AbortSignal.timeout(Math.min(15_000, deadline - Date.now())),
  });

  if (!response.ok) {
    throw new Error(
      `Persisted symbol verification failed with HTTP ${response.status}`
    );
  }

  const rows = z
    .array(
      z.object({
        debugId: debugId.nullish(),
        symbolType: z.string().nullish(),
        uuid: debugId.nullish(),
      })
    )
    .max(100)
    .parse(JSON.parse(await boundedBody(response)));

  for (const row of rows) {
    const identifier = row.debugId ?? row.uuid;

    if (!identifier) {
      continue;
    }

    for (const [wanted, kind] of missing) {
      if (
        normalizeDebugId(identifier) === normalizeDebugId(wanted) &&
        row.symbolType === kind
      ) {
        missing.delete(wanted);
      }
    }
  }

  const next = response.headers
    .get("link")
    ?.split(",")
    .find(
      (link) => link.includes('rel="next"') && link.includes('results="true"')
    );

  const nextCursor = /cursor="(?<cursor>[^"]{1,2048})"/u.exec(next ?? "")
    ?.groups?.["cursor"];

  // Read only the opaque cursor; never follow a response URL with credentials.
  return missing.size && nextCursor
    ? persistedPage(missing, nextCursor, page + 1)
    : missing;
};

const verifyPersisted = async (): Promise<void> => {
  const missing = await persistedPage(new Map(expected));

  if (missing.size === 0) {
    return;
  }

  if (Date.now() + 2000 >= deadline) {
    throw new Error(
      `Uploaded symbols were not persisted: ${[...missing.keys()].slice(0, 10).join(", ")}`
    );
  }

  await pause(2000);
  await verifyPersisted();
};

await verifyPersisted();

process.stdout.write(
  `${JSON.stringify({
    event: "MOBILE_SYMBOLS_PERSISTED",
    nativeDebugIds: [...nativeDebugIds],
    proguardUuid,
    release: manifest.release,
  })}\n`
);
