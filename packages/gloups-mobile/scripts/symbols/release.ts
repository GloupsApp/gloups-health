// What makes a release's crashes readable, found in the files EAS keeps of it.
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Zip from "effect/encoding/Zip";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import type { SymbolFile } from "./sentry.ts";

export type Platform = "android" | "ios";

export class ReleaseError extends Schema.TaggedError<
  ReleaseError,
  { readonly brand: unique symbol }
>()("ReleaseError", {
  message: Schema.String,
}) {}

/** Runs a command, and gives what it wrote once it has gone well. */
export const run = Effect.fn("run")(function* (
  command: string,
  ...args: readonly string[]
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(
    ChildProcess.make(command, args, { extendEnv: true, stderr: "inherit" })
  );
  const [output, exitCode] = yield* Effect.all(
    [child.stdout.pipe(Stream.decodeText, Stream.mkString), child.exitCode],
    { concurrency: 2 }
  );

  return exitCode === 0
    ? output
    : yield* ReleaseError.make({
        message: `${command} ended with ${exitCode}`,
      });
}, Effect.scoped);

/** Where a release keeps each, from the folder its files are unpacked in. */
const PLACES = {
  android: {
    bundle: /\/assets\/index\.android\.bundle$/u,
    map: /\/index\.android\.bundle\.map$/u,
    symbols:
      /\/com\.android\.tools\.build\.(?:debugsymbols\/.+\.dbg|obfuscation\/proguard\.map)$/u,
  },
  ios: {
    bundle: /\.app\/main\.jsbundle$/u,
    map: /\/main\.jsbundle\.map$/u,
    symbols: /\.dSYM\/Contents\/Resources\/DWARF\/[^/]+$/u,
  },
} as const satisfies Record<Platform, Record<string, RegExp>>;

// Sentry's Metro plugin writes it, and Hermes keeps it, in one piece.
const DEBUG_ID = /sentry-dbid-([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})/u;

const Manifest = Schema.fromJsonString(
  Schema.Struct({
    files: Schema.Record(
      Schema.String,
      Schema.Struct({
        headers: Schema.Record(Schema.String, Schema.String),
        type: Schema.Literals(["minified_source", "source_map"]),
        url: Schema.String,
      })
    ),
  })
);

/** "SYSB", and the version of the format: Sentry reads no bundle without. */
const HEADER = Uint8Array.of(0x53, 0x59, 0x53, 0x42, 2, 0, 0, 0);

/**
 * A source map as Sentry stores one: a zip that names the bundle each file is
 * of. It comes out the same each time, so a second upload finds the first.
 */
export const artifactBundle = Effect.fn("artifactBundle")(function* ({
  bundle,
  debugId,
  map,
}: {
  readonly bundle: string;
  readonly debugId: string;
  readonly map: Uint8Array;
}) {
  const headers = { "debug-id": debugId };
  const manifest = yield* Schema.encodeEffect(Manifest)({
    files: {
      [`_/_/${bundle}`]: {
        headers: { ...headers, sourcemap: `${bundle}.map` },
        type: "minified_source",
        url: `app:///${bundle}`,
      },
      [`_/_/${bundle}.map`]: {
        headers,
        type: "source_map",
        url: `app:///${bundle}.map`,
      },
    },
  });

  const zip = yield* Stream.make(
    Zip.file("manifest.json", manifest),
    // Sentry looks for the bundle before its map. Hermes's is no text, and the
    // map alone tells the lines, so a word stands for it.
    Zip.file(`_/_/${bundle}`, `//# debugId=${debugId}\n`),
    Zip.file(`_/_/${bundle}.map`, map)
  ).pipe(Stream.pipeThroughChannel(Zip.encode()), Stream.runCollect);

  return Uint8Array.from(Buffer.concat([HEADER, ...zip]));
});

/** The files of a release unpacked in `folder`, ready to send. */
export const symbolsOf = Effect.fn("symbolsOf")(function* ({
  build,
  folder,
  platform,
}: {
  /** The id of the EAS build, which its crashes carry on Android. */
  readonly build: string;
  readonly folder: string;
  readonly platform: Platform;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const places = PLACES[platform];

  const listed = Effect.map(
    fs.readDirectory(folder, { recursive: true }),
    Arr.map((name) => path.join(folder, name))
  );
  const packed = yield* listed;
  yield* Effect.forEach(
    Arr.filter(packed, Str.endsWith(".dSYM.zip")),
    (zip) => run("unzip", "-qo", zip, "-d", path.dirname(zip)),
    { concurrency: 1 }
  );
  const files = yield* listed;

  const found = Effect.fnUntraced(function* (place: keyof typeof places) {
    const matching = Arr.filter(files, (file) => places[place].test(file));

    return Arr.isArrayNonEmpty(matching)
      ? matching
      : yield* ReleaseError.make({
          message: `The ${platform} release holds no ${place}`,
        });
  });

  const [bundle] = yield* found("bundle");
  const [map] = yield* found("map");
  const symbols = yield* found("symbols");

  const code = yield* fs.readFile(bundle);
  const debugId = DEBUG_ID.exec(Buffer.from(code).toString("latin1"))?.[1];

  if (debugId === undefined) {
    return yield* ReleaseError.make({
      message: "The bundle has no debug id, so no crash could find its map",
    });
  }

  const name = path.basename(bundle);

  const sourceMap: SymbolFile = {
    bytes: yield* artifactBundle({
      bundle: name,
      debugId,
      map: yield* fs.readFile(map),
    }),
    name: `${name}.map`,
  };

  return {
    sourceMap,
    // Read one at a time as they are sent: together they fill the memory.
    symbols: Arr.map(symbols, (file) =>
      Effect.map(fs.readFile(file), (bytes): SymbolFile =>
        path.basename(file) === "proguard.map"
          ? { bytes, debugId: build, name: `/proguard/${build}.txt` }
          : { bytes, name: path.basename(file) }
      )
    ),
  };
});
