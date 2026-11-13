/**
 * Sends a finished iOS build's source maps and dSYMs to GlitchTip, so its
 * crashes read as code. GlitchTip stays private: the upload goes through an SSH
 * forward to the server, and the token comes from the environment or the
 * Keychain item gloups-glitchtip-token.
 *
 *   bun run symbols:upload [eas-build-id]
 *
 * Without an id, it takes the latest finished iOS build.
 */
import { execFile, spawn } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const EAS = ["bunx", "eas-cli@27.5.0"] as const;
const FORWARD_PORT = 3180;
const SSH_HOST = process.env["GLOUPS_SSH_HOST"] ?? "srv1";
const exec = promisify(execFile);

interface Build {
  id: string;
  appVersion: string;
  appBuildVersion: string;
  artifacts?: { buildArtifactsUrl?: string };
}

async function run(
  [command, ...args]: [string, ...string[]],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}
) {
  const { stdout } = await exec(command, args, {
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });

  return stdout;
}

async function findBuild(id: string | undefined): Promise<Build> {
  if (id !== undefined) {
    return JSON.parse(await run([...EAS, "build:view", id, "--json"])) as Build;
  }
  const list = [
    "build:list",
    "--platform",
    "ios",
    "--status",
    "finished",
    "--limit",
    "1",
  ];

  const [latest] = JSON.parse(
    await run([...EAS, ...list, "--json", "--non-interactive"])
  ) as Build[];

  if (latest === undefined) {
    throw new Error("No finished iOS build");
  }
  return latest;
}

/** Answers once the forward takes connections. */
async function forwardOpens() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const open = await new Promise<boolean>((resolve) => {
      const socket = connect(FORWARD_PORT, "127.0.0.1");
      socket.once("connect", () => {
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => resolve(false));
    });

    if (open) {
      return;
    }
    await sleep(500);
  }

  throw new Error("The SSH forward did not open");
}

/** The upload token lives in the login Keychain, so a release needs no variable set by hand. */
const KEYCHAIN_ITEM = "gloups-glitchtip-token";

async function keychainToken(): Promise<string | undefined> {
  if (process.platform !== "darwin") {
    return undefined;
  }
  try {
    const { stdout } = await exec("security", [
      "find-generic-password",
      "-s",
      KEYCHAIN_ITEM,
      "-w",
    ]);

    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

process.env["SENTRY_AUTH_TOKEN"] ||= await keychainToken();

if (!process.env["SENTRY_AUTH_TOKEN"]) {
  throw new Error(
    `Set SENTRY_AUTH_TOKEN, or store the token in the Keychain item ${KEYCHAIN_ITEM}`
  );
}

const build = await findBuild(process.argv[2]);
const url = build.artifacts?.buildArtifactsUrl;

if (url === undefined) {
  throw new Error(`Build ${build.id} has no artifacts`);
}
console.log(
  `Uploading symbols for ${build.appVersion} (${build.appBuildVersion})`
);

const dir = await mkdtemp(join(tmpdir(), "gloups-symbols-"));

const forward = spawn(
  "ssh",
  [
    "-o",
    "BatchMode=yes",
    "-o",
    "ExitOnForwardFailure=yes",
    "-N",
    "-L",
    `${FORWARD_PORT}:127.0.0.1:${FORWARD_PORT}`,
    SSH_HOST,
  ],
  { stdio: ["ignore", "ignore", "inherit"] }
);

try {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`The artifacts answered ${response.status}`);
  }
  await writeFile(
    join(dir, "artifacts.tar.gz"),
    Buffer.from(await response.arrayBuffer())
  );
  await run(["tar", "-xzf", "artifacts.tar.gz"], { cwd: dir });

  const app = join(dir, "packages/gloups-mobile");
  const built = join(app, "ios/build");
  const dsyms = join(built, "dsym");

  const archives = (await readdir(built)).filter((name) =>
    name.endsWith(".dSYM.zip")
  );

  if (archives.length === 0) {
    throw new Error("The build holds no dSYM");
  }
  for (const archive of archives) {
    await run(["unzip", "-qo", join(built, archive), "-d", dsyms]);
  }

  await forwardOpens();

  const env = {
    ...process.env,
    SENTRY_ORG: "gloups",
    SENTRY_PROJECT: "mobile",
    SENTRY_URL: `http://localhost:${FORWARD_PORT}/`,
  };

  const release = `gloups-mobile.${build.appVersion}`;
  const maps = join(app, "observability-artifacts/ios");
  console.log(
    await run(
      [
        "bunx",
        "sentry-cli",
        "sourcemaps",
        "upload",
        "--release",
        release,
        maps,
      ],
      { env }
    )
  );
  console.log(
    await run(["bunx", "sentry-cli", "debug-files", "upload", dsyms], { env })
  );
} finally {
  forward.kill();
  await rm(dir, { force: true, recursive: true });
}
