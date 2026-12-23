// Runs in place of React Native's own step, so the composed Hermes map keeps the
// debug id that ties it to the bundle, and is kept as a build artifact.
const { spawnSync } = require("node:child_process");

const {
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} = require("node:fs");

const path = require("node:path");

const args = process.argv.slice(2);
const [source] = args;
const output = args[args.indexOf("-o") + 1];

if (!source || !args.includes("-o") || !output) {
  throw new Error("Expected a packager map, a Hermes map, and -o");
}

const { debugId, debug_id: legacyDebugId } = JSON.parse(
  readFileSync(source, "utf-8")
);

const id = debugId ?? legacyDebugId;

if (!id) {
  throw new Error(
    "The Metro map has no debug id, so it could not be matched to the bundle"
  );
}

mkdirSync(path.dirname(output), { recursive: true });

const reactNative = path.dirname(require.resolve("react-native/package.json"));

const compose = spawnSync(
  process.execPath,
  [path.join(reactNative, "scripts/compose-source-maps.js"), ...args],
  {
    stdio: "inherit",
  }
);

if (compose.error) {
  throw compose.error;
}

if (compose.status !== 0) {
  process.exit(compose.status ?? 1);
}

const map = JSON.parse(readFileSync(output, "utf-8"));

writeFileSync(output, JSON.stringify({ ...map, debugId: id, debug_id: id }));

copyFileSync(
  source.replace(/\.map$/u, ""),
  path.join(path.dirname(output), "main.jsbundle")
);
