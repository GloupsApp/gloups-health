import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Zip from "effect/encoding/Zip";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import {
  artifactBundle,
  type Platform,
  symbolsOf,
} from "../../scripts/symbols/release.ts";
import { uploadBundle, uploadDebugFile } from "../../scripts/symbols/sentry.ts";
import { CHUNK_SIZE, layer, SentryServer } from "./sentry-api.ts";

const DEBUG_ID = "7b142aa6-973f-48e2-9ba1-ba9675867b6d";

/** A file of so many chunks, no two alike, the last one short. */
const file = (chunks: number) => ({
  bytes: Uint8Array.from(
    Arr.makeBy(chunks * CHUNK_SIZE - 1, (index) =>
      Math.floor(index / CHUNK_SIZE)
    )
  ),
  name: "Gloups",
});

describe("a file sent to Sentry", () => {
  it.live("arrives whole, in requests no larger than allowed", () =>
    Effect.gen(function* () {
      const server = yield* SentryServer;
      yield* uploadDebugFile(file(5));

      expect(server.files.get("Gloups")).toStrictEqual(file(5).bytes);
      expect(Arr.sort(server.sent, Order.Number)).toStrictEqual([1, 2, 2]);
    }).pipe(Effect.provide(layer))
  );

  it.live("is resumed where it stopped, and never sent twice", () =>
    Effect.gen(function* () {
      const server = yield* SentryServer;
      yield* uploadDebugFile(file(5));
      server.sent.length = 0;
      yield* uploadDebugFile(file(5));

      expect(server.sent).toStrictEqual([]);

      // As when it stopped after three of the five.
      server.files.clear();
      for (const checksum of Arr.takeRight(server.chunks.keys(), 2)) {
        server.chunks.delete(checksum);
      }
      yield* uploadDebugFile(file(5));

      expect(server.sent).toStrictEqual([2]);
      expect(server.files.get("Gloups")).toStrictEqual(file(5).bytes);
    }).pipe(Effect.provide(layer))
  );

  it.live("is refused with the server's own reason", () =>
    Effect.gen(function* () {
      const server = yield* SentryServer;
      server.refusal = "Unsupported debug information file";

      const refused = yield* Effect.flip(uploadDebugFile(file(1)));

      expect(refused).toMatchObject({
        message: "Gloups: Unsupported debug information file",
      });
    }).pipe(Effect.provide(layer))
  );

  it.live("is given up when the server keeps nothing of it", () =>
    Effect.gen(function* () {
      const server = yield* SentryServer;
      server.forgets = true;

      const refused = yield* Effect.flip(uploadDebugFile(file(1)));

      expect(refused).toMatchObject({
        message: "Gloups: the server lost what it was sent",
      });
    }).pipe(Effect.provide(layer))
  );

  it.live("is not sent when it is larger than the server takes", () =>
    Effect.gen(function* () {
      const server = yield* SentryServer;

      const refused = yield* Effect.flip(uploadDebugFile(file(101)));

      expect(refused).toMatchObject({
        message: "Gloups: 100999 bytes is too large",
      });
      expect(server.sent).toStrictEqual([]);
    }).pipe(Effect.provide(layer))
  );

  it.live("keeps the debug id it is given", () =>
    Effect.gen(function* () {
      const server = yield* SentryServer;
      yield* uploadDebugFile({ ...file(1), debugId: DEBUG_ID });

      expect([...server.files.keys()]).toStrictEqual([`Gloups ${DEBUG_ID}`]);
    }).pipe(Effect.provide(layer))
  );

  it.live("belongs to its release and its build, for a source map", () =>
    Effect.gen(function* () {
      const server = yield* SentryServer;
      yield* uploadBundle({
        dist: "23",
        file: file(1),
        release: "gloups-mobile.1.0.0",
      });

      expect(server.files.get("gloups-mobile.1.0.0 (23)")).toStrictEqual(
        file(1).bytes
      );
    }).pipe(Effect.provide(layer))
  );
});

const parse = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

/** The text of each file of a source map's bundle. */
const contentsOf = (bundle: Uint8Array) =>
  Stream.make(bundle.subarray(8)).pipe(
    Stream.pipeThroughChannel(Zip.decode()),
    Stream.mapEffect(({ body, header }) =>
      Effect.map(
        body.pipe(Stream.decodeText, Stream.mkString),
        (text) => [header.path, text] as const
      )
    ),
    Stream.runCollect,
    Effect.map((entries) => Record.fromEntries(entries))
  );

describe("a source map's bundle", () => {
  it.effect("ties the map to the id its crashes carry", () =>
    Effect.gen(function* () {
      const bundle = yield* artifactBundle({
        bundle: "main.jsbundle",
        debugId: DEBUG_ID,
        map: new TextEncoder().encode('{"mappings":""}'),
      });
      const contents = yield* contentsOf(bundle);
      const manifest = yield* parse(contents["manifest.json"]);

      expect(Buffer.from(bundle.subarray(0, 8)).toString("latin1")).toBe(
        "SYSB\u0002\0\0\0"
      );
      expect(manifest).toStrictEqual({
        files: {
          "_/_/main.jsbundle": {
            headers: { "debug-id": DEBUG_ID, sourcemap: "main.jsbundle.map" },
            type: "minified_source",
            url: "app:///main.jsbundle",
          },
          "_/_/main.jsbundle.map": {
            headers: { "debug-id": DEBUG_ID },
            type: "source_map",
            url: "app:///main.jsbundle.map",
          },
        },
      });
      expect(contents["_/_/main.jsbundle"]).toContain(DEBUG_ID);
      expect(contents["_/_/main.jsbundle.map"]).toBe('{"mappings":""}');
    })
  );

  it.effect("is the same each time, so a second upload finds the first", () =>
    Effect.gen(function* () {
      const made = artifactBundle({
        bundle: "main.jsbundle",
        debugId: DEBUG_ID,
        map: new Uint8Array(1000),
      });

      const [first, second] = yield* Effect.all([made, made], {
        concurrency: 1,
      });

      expect(first).toStrictEqual(second);
    })
  );
});

const APP = "packages/gloups-mobile";
const SYMBOLS =
  "BUNDLE-METADATA/com.android.tools.build.debugsymbols/arm64-v8a/libgloups.so.dbg";
const MAPPING =
  "BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map";

const BUILD = "2f3eb934-d339-4b64-89cf-1becb87b00be";

const RELEASES = {
  android: {
    "base/assets/index.android.bundle": `HBC\0sentry-dbid-${DEBUG_ID}\0`,
    [SYMBOLS]: "elf",
    [MAPPING]: "a -> b",
    [`${APP}/android/app/build/index.android.bundle.map`]: "{}",
  },
  ios: {
    "Payload/Gloups.app/main.jsbundle": `HBC\0sentry-dbid-${DEBUG_ID}\0`,
    [`${APP}/ios/main.jsbundle.map`]: "{}",
  },
} as const satisfies Record<Platform, Record<string, string>>;

/** Finds the symbols of the release whose unpacked files are `files`. */
const found = Effect.fnUntraced(
  function* (platform: Platform, files: Readonly<Record<string, string>>) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const folder = yield* fs.makeTempDirectoryScoped();

    yield* Effect.forEach(
      Record.toEntries(files),
      ([name, text]) => {
        const to = path.join(folder, name);

        return Effect.andThen(
          fs.makeDirectory(path.dirname(to), { recursive: true }),
          fs.writeFileString(to, text)
        );
      },
      { concurrency: 1 }
    );

    if (platform === "ios") {
      const zip = path.join(folder, APP, "ios/build/Gloups.app.dSYM.zip");
      yield* fs.makeDirectory(path.dirname(zip), { recursive: true });
      yield* Stream.make(
        Zip.file("Gloups.app.dSYM/Contents/Info.plist", "a list"),
        Zip.file("Gloups.app.dSYM/Contents/Resources/DWARF/Gloups", "macho")
      ).pipe(Stream.pipeThroughChannel(Zip.encode()), Stream.run(fs.sink(zip)));
    }

    const { sourceMap, symbols } = yield* symbolsOf({
      build: BUILD,
      folder,
      platform,
    });
    const read = yield* Effect.all(symbols, { concurrency: 1 });

    return {
      sourceMap: sourceMap.name,
      symbols: Arr.map(read, ({ bytes, debugId, name }) => [
        name,
        Buffer.from(bytes).toString("utf-8"),
        debugId,
      ]),
    };
  },
  Effect.scoped,
  Effect.provide(NodeServices.layer)
);

describe("the files of a release", () => {
  it.effect("are its map and its dSYMs, on iOS", () =>
    Effect.gen(function* () {
      const release = yield* found("ios", RELEASES.ios);

      expect(release).toStrictEqual({
        sourceMap: "main.jsbundle.map",
        symbols: [["Gloups", "macho", undefined]],
      });
    })
  );

  it.effect(
    "are its map and its libraries' symbols and R8's names, on Android",
    () =>
      Effect.gen(function* () {
        const release = yield* found("android", RELEASES.android);

        expect(release).toStrictEqual({
          sourceMap: "index.android.bundle.map",
          symbols: expect.arrayContaining([
            ["libgloups.so.dbg", "elf", undefined],
            [`/proguard/${BUILD}.txt`, "a -> b", BUILD],
          ]),
        });
      })
  );

  it.effect("are not sent when one is not there, or cannot be used", () =>
    Effect.gen(function* () {
      const stripped = yield* Effect.flip(
        found(
          "android",
          Record.filter(
            RELEASES.android,
            (_, name) => name !== SYMBOLS && name !== MAPPING
          )
        )
      );
      const nameless = yield* Effect.flip(
        found("android", {
          ...RELEASES.android,
          "base/assets/index.android.bundle": "HBC",
        })
      );

      expect([stripped.message, nameless.message]).toStrictEqual([
        "The android release holds no symbols",
        "The bundle has no debug id, so no crash could find its map",
      ]);
    })
  );
});
