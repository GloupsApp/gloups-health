/**
 * Sends a finished iOS build's source maps and dSYMs to GlitchTip, so its
 * crashes read as code. GlitchTip stays private: the upload goes through an SSH
 * forward to the server, and the token comes from the environment or the
 * field SENTRY_AUTH_TOKEN of the Proton Pass item "GlitchTip token" (vault
 * "Gloups", or the one GLOUPS_PASS_VAULT names), read with pass-cli.
 *
 *   bun run symbols:upload [eas-build-id]
 *
 * Without an id, it takes the latest finished iOS build.
 */
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const EAS = ["bunx", "eas-cli@27.5.0"] as const;
const FORWARD_PORT = 3180;
const FORWARD_ATTEMPTS = 40;
const SSH_HOST = process.env["GLOUPS_SSH_HOST"] ?? "srv1";
const exec = promisify(execFile);

interface Build {
  id: string;
  appVersion: string;
  appBuildVersion: string;
  artifacts?: { buildArtifactsUrl?: string };
}

type Command = [string, ...string[]];

const run = async (
  [command, ...args]: Command,
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}
) => {
  const { stdout } = await exec(command, args, {
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });

  return stdout;
};

/** Runs the commands one after the other, each once the one before has ended. */
const runInTurn = async ([first, ...rest]: Command[]): Promise<void> => {
  if (first === undefined) {
    return;
  }

  await run(first);
  await runInTurn(rest);
};

const findBuild = async (id: string | undefined): Promise<Build> => {
  if (id !== undefined) {
    const viewed: Build = JSON.parse(
      await run([...EAS, "build:view", id, "--json"])
    );

    return viewed;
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

  const listed: Build[] = JSON.parse(
    await run([...EAS, ...list, "--json", "--non-interactive"])
  );

  const [latest] = listed;

  if (latest === undefined) {
    throw new Error("No finished iOS build");
  }

  return latest;
};

/** Whether the forward takes a connection right now. */
const forwardTakesConnections = async (): Promise<boolean> => {
  const socket = connect(FORWARD_PORT, "127.0.0.1");

  try {
    // `once` rejects when the socket emits "error" first.
    await once(socket, "connect");
    socket.destroy();

    return true;
  } catch {
    return false;
  }
};

/** Answers once the forward takes connections. */
const forwardOpens = async (attempt = 0): Promise<void> => {
  if (await forwardTakesConnections()) {
    return;
  }

  await sleep(500);

  if (attempt + 1 >= FORWARD_ATTEMPTS) {
    throw new Error("The SSH forward did not open");
  }

  await forwardOpens(attempt + 1);
};

/** The upload token lives in Proton Pass, so a release needs no variable set by hand. */
const PASS_VAULT = process.env["GLOUPS_PASS_VAULT"] || "Gloups";
const PASS_ITEM = "GlitchTip token";

const passToken = async (): Promise<string | undefined> => {
  try {
    const { stdout } = await exec("pass-cli", [
      "item",
      "view",
      "--vault-name",
      PASS_VAULT,
      "--item-title",
      PASS_ITEM,
      "--field",
      "SENTRY_AUTH_TOKEN",
    ]);

    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
};

process.env["SENTRY_AUTH_TOKEN"] ||= await passToken();

if (!process.env["SENTRY_AUTH_TOKEN"]) {
  throw new Error(
    `Set SENTRY_AUTH_TOKEN, or store it as the field SENTRY_AUTH_TOKEN of "${PASS_ITEM}" in the Proton Pass vault "${PASS_VAULT}" (pass-cli login)`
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

const dir = await mkdtemp(path.join(tmpdir(), "gloups-symbols-"));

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
    path.join(dir, "artifacts.tar.gz"),
    Buffer.from(await response.arrayBuffer())
  );
  await run(["tar", "-xzf", "artifacts.tar.gz"], { cwd: dir });

  const app = path.join(dir, "packages/gloups-mobile");
  const built = path.join(app, "ios/build");
  const dsyms = path.join(built, "dsym");

  const names = await readdir(built);
  const archives = names.filter((name) => name.endsWith(".dSYM.zip"));

  if (archives.length === 0) {
    throw new Error("The build holds no dSYM");
  }

  await runInTurn(
    archives.map((archive) => [
      "unzip",
      "-qo",
      path.join(built, archive),
      "-d",
      dsyms,
    ])
  );

  await forwardOpens();

  const env = {
    ...process.env,
    SENTRY_ORG: "gloups",
    SENTRY_PROJECT: "mobile",
    SENTRY_URL: `http://localhost:${FORWARD_PORT}/`,
  };

  const release = `gloups-mobile.${build.appVersion}`;
  const maps = path.join(app, "observability-artifacts/ios");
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
