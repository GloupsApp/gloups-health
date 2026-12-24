// A phone that downloads catalogues, on real files and a real SQLite.
import { ResponseType } from "@effect/ui-native/NativeHttpClient";
import { expect } from "@effect/vitest";
import type { OfflineManifest } from "@gloups/domain/Catalogue.external";
import { elsewhere } from "@gloups/domain/testing/turns";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import {
  OfflineCatalogue,
  offlineCatalogueLive,
} from "../../src/catalogue/services/OfflineCatalogue.ts";
import * as Files from "../../src/native/services/Files.ts";
import * as Locales from "../../src/native/services/Locales.ts";
import * as Sqlite from "../../src/native/services/testing/Sqlite.ts";
import { buildCatalogue, type Shelf } from "./build-catalogue.ts";

export const FRENCH = "2026-09-10T18:07:22.651Z";

export const american: OfflineManifest = {
  bytes: 40 * 1024 * 1024,
  country: "us",
  delta: null,
  products: 812_000,
  version: "2026-11-06T04:00:00.000Z",
};

export type Answer =
  | { readonly status: number; readonly body: Uint8Array | string }
  /** The network goes while the file arrives. */
  | "cut";

interface Asked {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

const pathOf = (uri: string) => Str.replace(uri, /^file:\/\//u, "");

/** A phone hands over bytes to a request that asks for them, and text to any other. */
export const exact =
  (answer: Response) =>
  (fiber: Fiber.Fiber<unknown, unknown>): Response =>
    fiber.getRef(ResponseType) === "binary"
      ? answer
      : new Response("no bytes", { status: 500 });

/** Another thread reads and writes the files. */
const onDisk = <A, E, R>(work: Effect.Effect<A, E, R>) =>
  work.pipe(Effect.orDie, elsewhere);

/** A phone in France, and a server that answers what a test says. */
export const makeShelf = Effect.fnUntraced(function* () {
  const disk = yield* FileSystem.FileSystem;
  const documents = yield* disk.makeTempDirectoryScoped();
  const folder = `${documents}/SQLite`;
  yield* disk.makeDirectory(folder);
  const storage = yield* Layer.build(KeyValueStore.layerMemory);
  const store = Context.get(storage, KeyValueStore.KeyValueStore);
  const asked: Asked[] = [];
  const server: {
    /** The whole file, by the path and the query that ask for it. */
    file: (asked: Asked) => Answer;
    changes: () => Answer;
    /** How many bytes are on the phone after each piece. */
    pieces: readonly number[];
    /** What the file waits for before it is whole. */
    until: Effect.Effect<void>;
  } = {
    changes: () => ({ body: "", status: 404 }),
    file: () => ({ body: "", status: 404 }),
    pieces: [],
    until: Effect.void,
  };

  const write = (uri: string, contents: Uint8Array | string) =>
    onDisk(
      Str.isString(contents)
        ? disk.writeFileString(pathOf(uri), contents)
        : disk.writeFile(pathOf(uri), contents)
    );

  const files = Layer.succeed(
    Files.Files,
    Files.Files.of({
      cache: Effect.succeed(`file://${documents}/cache/`),
      documents: Effect.succeed(`file://${documents}/`),
      download: ({ headers, to, url }) =>
        Stream.fromIterable(
          Arr.map(server.pieces, (bytes) => ({ bytes, total: null }))
        ).pipe(
          Stream.concat(
            Stream.fromEffectDrain(
              Effect.gen(function* () {
                asked.push({ headers, url });
                yield* server.until;
                const answer = server.file({ headers, url });

                if (answer === "cut" || answer.status !== 200) {
                  return yield* Files.DownloadRefused.make({
                    status: answer === "cut" ? null : answer.status,
                  });
                }

                yield* write(to, answer.body);
              })
            )
          )
        ),
      makeDirectory: (uri) =>
        onDisk(disk.makeDirectory(pathOf(uri), { recursive: true })),
      move: (from, to) => onDisk(disk.rename(pathOf(from), pathOf(to))),
      read: (uri) => onDisk(disk.readFile(pathOf(uri))),
      remove: (uri) => onDisk(disk.remove(pathOf(uri), { force: true })),
      write,
    })
  );

  const http = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, _url, _signal, fiber) =>
      Effect.sync(() => {
        asked.push({ headers: request.headers, url: request.url });
        const answer = server.changes();
        const { body, status } =
          answer === "cut" ? { body: "", status: 502 } : answer;

        return HttpClientResponse.fromWeb(
          request,
          exact(new Response(Buffer.from(body), { status }))(fiber)
        );
      })
    )
  );

  /** One launch of the app. */
  const app = (region: string | null = "FR") =>
    offlineCatalogueLive({
      baseUrl: "https://api.example.test",
      token: Effect.succeed(Redacted.make("synthetic")),
    }).pipe(
      Layer.provide([
        files,
        http,
        Layer.succeed(KeyValueStore.KeyValueStore, store),
        Locales.layerTest([
          { languageCode: "fr", languageTag: "fr-FR", regionCode: region },
        ]),
        Sqlite.layerTest(folder),
      ])
    );

  /** What an earlier build of the app left: a file, and three keys. */
  const holdFrench = Effect.fnUntraced(function* (shelf: Shelf) {
    yield* buildCatalogue(`${folder}/catalog-fr.db`, shelf);
    yield* store.set("gloups.catalog.version", FRENCH);
    yield* store.set("gloups.catalog.products", String(shelf.rows.length));
  });

  /** The bytes of a catalogue, for the server to send. */
  const packed = Effect.fnUntraced(function* (shelf: Shelf) {
    const path = `${documents}/build.db`;
    yield* buildCatalogue(path, shelf);
    const body = yield* disk.readFile(path);

    return { body, status: 200 };
  });

  return {
    app,
    asked,
    has: (name: string) => disk.exists(`${folder}/${name}`),
    holdFrench,
    packed,
    server,
    store,
  };
});

/** What the phone says once nothing is on its way any more. */
export const settled = OfflineCatalogue.use(({ state }) =>
  state.pipe(
    Stream.filter(({ arriving }) => arriving === null),
    Stream.runHead,
    Effect.flatMap(Effect.fromOption),
    Effect.orDie
  )
);

/** Asks for a catalogue, and waits for what comes of it. */
export const brought = (manifest: OfflineManifest) =>
  OfflineCatalogue.use(({ fetch }) => Effect.andThen(fetch(manifest), settled));

/** Expects an effect to answer that, or to have it in its answer. */
export const answers =
  (expected: unknown) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<void, E, R> =>
    Effect.map(effect, (answer) =>
      expect<unknown>(answer).toStrictEqual(expected)
    );
export const resembles =
  (expected: object) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<void, E, R> =>
    Effect.map(effect, (answer) =>
      expect<unknown>(answer).toMatchObject(expected)
    );
