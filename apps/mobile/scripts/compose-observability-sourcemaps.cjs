const { spawnSync } = require("node:child_process");

const {
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} = require("node:fs");

const path = require("node:path");
const { z } = require("zod");

const args = process.argv.slice(2);
const [source] = args;
const outputIndex = args.indexOf("-o");
const output = args[outputIndex + 1];

if (!source || outputIndex === -1 || !output) {
  throw new Error("Expected packager map, Hermes map and -o output map");
}

const metadata = z
  .object({ debugId: z.uuid().optional(), debug_id: z.uuid().optional() })
  .parse(JSON.parse(readFileSync(source, "utf-8")));

const debugId = metadata.debugId ?? metadata.debug_id;

if (!debugId) {
  throw new Error(
    "The Metro map has no debug ID; refusing to archive an unmatched Hermes map"
  );
}

mkdirSync(path.dirname(output), { recursive: true });

const reactNativeRoot = path.dirname(
  require.resolve("react-native/package.json")
);

const composition = spawnSync(
  process.execPath,
  [path.resolve(reactNativeRoot, "scripts/compose-source-maps.js"), ...args],
  { stdio: "inherit" }
);

if (composition.error) {
  throw composition.error;
}

if (composition.status !== 0) {
  process.exit(composition.status ?? 1);
}

const map = z
  .record(z.string(), z.unknown())
  .parse(JSON.parse(readFileSync(output, "utf-8")));

map.debugId = debugId;

map.debug_id = debugId;

writeFileSync(output, JSON.stringify(map));

const archive =
  process.env.GLOUPS_OBSERVABILITY_ARTIFACT_DIR ??
  path.resolve(__dirname, "../observability-artifacts/ios");

mkdirSync(archive, { recursive: true });

copyFileSync(
  source.replace(/\.map$/u, ""),
  path.resolve(archive, "main.jsbundle")
);

if (path.resolve(output) !== path.resolve(archive, "main.jsbundle.map")) {
  copyFileSync(output, path.resolve(archive, "main.jsbundle.map"));
}
