#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import nodePath from "node:path";

import { z } from "zod";

const appRoot = nodePath.resolve(z.string().min(1).parse(process.argv[2]));

const platform = z
  .enum(["ios", "android"])
  .parse(process.env["EAS_BUILD_PLATFORM"]);

const release = z
  .string()
  .regex(/^[\w.+-]{1,64}$/u)
  .parse(process.env["EXPO_PUBLIC_RELEASE"]);

const archive = nodePath.resolve(appRoot, "observability-artifacts", platform);

mkdirSync(archive, { recursive: true });

const pathsWithin = (root: string, suffixes: string[]): string[] => {
  if (!existsSync(root)) {
    return [];
  }

  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = nodePath.resolve(root, entry.name);

    if (suffixes.some((suffix) => entry.name.endsWith(suffix))) {
      return [path];
    }

    return entry.isDirectory() ? pathsWithin(path, suffixes) : [];
  });
};

if (platform === "android") {
  const build = nodePath.resolve(appRoot, "android/app/build");

  const sourceMap = nodePath.resolve(
    build,
    "generated/sourcemaps/react/release/index.android.bundle.map"
  );

  const packagerMap = nodePath.resolve(
    build,
    "intermediates/sourcemaps/react/release/index.android.bundle.packager.map"
  );

  const metadata = z
    .object({ debugId: z.uuid().optional(), debug_id: z.uuid().optional() })
    .parse(JSON.parse(readFileSync(packagerMap, "utf-8")));

  const debugId = z.uuid().parse(metadata.debugId ?? metadata.debug_id);

  const map = z
    .record(z.string(), z.unknown())
    .parse(JSON.parse(readFileSync(sourceMap, "utf-8")));

  map["debugId"] = debugId;
  map["debug_id"] = debugId;
  writeFileSync(
    nodePath.resolve(archive, "index.android.bundle.map"),
    JSON.stringify(map)
  );
  copyFileSync(
    nodePath.resolve(
      build,
      "generated/assets/react/release/index.android.bundle"
    ),
    nodePath.resolve(archive, "index.android.bundle")
  );

  // bundleRelease embeds these files in the AAB without assembling the APK ZIP.
  const nativeMetadata = nodePath.resolve(
    build,
    "intermediates/native_debug_metadata/release/extractReleaseNativeDebugMetadata/out"
  );

  if (pathsWithin(nativeMetadata, [".so.dbg"]).length === 0) {
    throw new Error(
      "The Android release produced no full native debug symbols"
    );
  }

  execFileSync(
    "jar",
    [
      "cMf",
      nodePath.resolve(archive, "native-debug-symbols.zip"),
      "-C",
      nativeMetadata,
      ".",
    ],
    { stdio: "inherit" }
  );

  const mapping = nodePath.resolve(
    build,
    "outputs/mapping/release/mapping.txt"
  );

  if (existsSync(mapping)) {
    copyFileSync(mapping, nodePath.resolve(archive, "mapping.txt"));

    const properties = [
      ...pathsWithin(nodePath.resolve(build, "intermediates/assets/release"), [
        "sentry-debug-meta.properties",
      ]),
      ...pathsWithin(nodePath.resolve(build, "generated"), [
        "sentry-debug-meta.properties",
      ]),
    ];

    const source = properties.find((path) =>
      readFileSync(path, "utf-8").includes("io.sentry.ProguardUuids")
    );

    if (!source) {
      throw new Error(
        "The R8 map has no matching Sentry ProGuard UUID metadata"
      );
    }

    copyFileSync(
      source,
      nodePath.resolve(archive, "sentry-debug-meta.properties")
    );
  }
} else {
  if (
    !existsSync(nodePath.resolve(archive, "main.jsbundle.map")) ||
    !existsSync(nodePath.resolve(archive, "main.jsbundle"))
  ) {
    throw new Error(
      "The iOS Hermes composition hook did not stage the JavaScript bundle and map"
    );
  }

  const suffixes = [".dSYM", ".dSYM.zip"];

  const candidates: string[] = [];

  const recordedPath = nodePath.resolve(archive, "dsym-path.txt");

  if (existsSync(recordedPath)) {
    const symbolPath = readFileSync(recordedPath, "utf-8").trim();

    if (!symbolPath.endsWith(".dSYM") || !existsSync(symbolPath)) {
      throw new Error("The native build's recorded dSYM path was not produced");
    }

    candidates.push(symbolPath);
    rmSync(recordedPath);
  } else {
    candidates.push(
      ...pathsWithin(nodePath.resolve(appRoot, "ios/build"), suffixes)
    );
  }

  if (candidates.length === 0 && process.env["EAS_BUILD"] === "true") {
    candidates.push(
      ...pathsWithin(
        nodePath.resolve(homedir(), "Library/Developer/Xcode/Archives"),
        suffixes
      )
    );
  }

  if (candidates.length === 0) {
    throw new Error(
      "No release dSYM archive was produced; refusing to finish an unsymbolicated release"
    );
  }

  const symbols = nodePath.resolve(archive, "native-symbols");
  rmSync(symbols, { force: true, recursive: true });
  mkdirSync(symbols, { recursive: true });

  for (const path of candidates) {
    cpSync(path, nodePath.resolve(symbols, nodePath.basename(path)), {
      recursive: true,
    });
  }
}

writeFileSync(
  nodePath.resolve(archive, "manifest.json"),
  JSON.stringify({ platform, release, schemaVersion: 1 }, null, 2)
);
