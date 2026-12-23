import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { expo, NativeError, uuid } from "./Module.ts";

/** The server answered a download with something else than the file. */
export class DownloadRefused extends Schema.TaggedError<
  DownloadRefused,
  { readonly brand: unique symbol }
>()("DownloadRefused", {
  /** Null when the phone gave the download up without an answer. */
  status: Schema.NullOr(Schema.Int),
}) {}

export interface Download {
  readonly url: string;
  readonly to: string;
  readonly headers: Readonly<Record<string, string>>;
}

export interface DownloadProgress {
  readonly bytes: number;
  /** Null when the server did not say, as for a file it compresses. */
  readonly total: number | null;
}

/** Files by their `file:` address. A folder's address ends with a slash. */
export class Files extends Context.Service<
  Files,
  {
    /** The folder a backup of the phone keeps. */
    readonly documents: Effect.Effect<string, NativeError>;
    /** The folder the system may empty. */
    readonly cache: Effect.Effect<string, NativeError>;
    readonly write: (
      uri: string,
      contents: string | Uint8Array
    ) => Effect.Effect<void, NativeError>;
    readonly read: (uri: string) => Effect.Effect<Uint8Array, NativeError>;
    /** A file, or a folder with all it holds. One that is gone is fine. */
    readonly remove: (uri: string) => Effect.Effect<void, NativeError>;
    /** With the folders above it. One that is there is fine. */
    readonly makeDirectory: (uri: string) => Effect.Effect<void, NativeError>;
    /** Replaces the file at `to`, if there is one. */
    readonly move: (
      from: string,
      to: string
    ) => Effect.Effect<void, NativeError>;
    /**
     * Tells how far it is, and ends once the whole file is at `to`. When it
     * fails or is interrupted, nothing is left there.
     */
    readonly download: (
      download: Download
    ) => Stream.Stream<DownloadProgress, NativeError | DownloadRefused>;
  }
>()("@gloups/mobile/native/services/Files") {}

interface ProgressEvent {
  readonly uuid: string;
  readonly data: {
    readonly totalBytesWritten: number;
    readonly totalBytesExpectedToWrite: number;
  };
}

interface ExponentFileSystem {
  readonly documentDirectory: string;
  readonly cacheDirectory: string;
  readonly writeAsStringAsync: (
    uri: string,
    contents: string,
    options: { readonly encoding?: "base64" }
  ) => Promise<void>;
  readonly readAsStringAsync: (
    uri: string,
    options: { readonly encoding: "base64" }
  ) => Promise<string>;
  readonly deleteAsync: (
    uri: string,
    options: { readonly idempotent: true }
  ) => Promise<void>;
  readonly makeDirectoryAsync: (
    uri: string,
    options: { readonly intermediates: true }
  ) => Promise<void>;
  readonly moveAsync: (options: {
    readonly from: string;
    readonly to: string;
  }) => Promise<void>;
  readonly downloadResumableStartAsync: (
    url: string,
    to: string,
    id: string,
    options: { readonly headers: Readonly<Record<string, string>> },
    resumeData: undefined
  ) => Promise<{ readonly status: number } | null | undefined>;
  readonly networkTaskCancelAsync: (id: string) => Promise<void>;
  readonly addListener: (
    event: "expo-file-system.downloadProgress",
    listener: (event: ProgressEvent) => void
  ) => { readonly remove: () => void };
}

const files = expo<ExponentFileSystem>("ExponentFileSystem");

const folder = (uri: string): string => `${Str.replace(uri, /\/*$/u, "")}/`;

const remove = (uri: string) =>
  files("remove", (native) => native.deleteAsync(uri, { idempotent: true }));

const download = ({ url, to, headers }: Download) =>
  Stream.callback<DownloadProgress, NativeError | DownloadRefused>(
    Effect.fnUntraced(function* (progress) {
      const id = yield* uuid;

      yield* Effect.acquireRelease(
        files("listen", (native) =>
          native.addListener(
            "expo-file-system.downloadProgress",
            ({ uuid: of, data }) => {
              if (of === id) {
                Queue.offerUnsafe(progress, {
                  bytes: data.totalBytesWritten,
                  total:
                    data.totalBytesExpectedToWrite > 0
                      ? data.totalBytesExpectedToWrite
                      : null,
                });
              }
            }
          )
        ),
        (subscription) => Effect.sync(() => subscription.remove())
      );

      yield* files("download", (native) =>
        native.downloadResumableStartAsync(url, to, id, { headers }, undefined)
      ).pipe(
        Effect.onInterrupt(() =>
          Effect.ignore(
            files("cancel", (native) => native.networkTaskCancelAsync(id))
          )
        ),
        // The phone writes a refusal's own page to the file, as if it were it.
        Effect.filterOrFail(
          (answer) => answer?.status === 200,
          (answer) => DownloadRefused.make({ status: answer?.status ?? null })
        ),
        Effect.onError(() => Effect.ignore(remove(to)))
      );

      yield* Queue.end(progress);
    })
  );

export const layer = Layer.succeed(
  Files,
  Files.of({
    documents: files("documents", (native) => folder(native.documentDirectory)),
    cache: files("cache", (native) => folder(native.cacheDirectory)),
    write: (uri, contents) =>
      files("write", (native) =>
        Predicate.isString(contents)
          ? native.writeAsStringAsync(uri, contents, {})
          : native.writeAsStringAsync(uri, Base64.encode(contents), {
              encoding: "base64",
            })
      ),
    read: (uri) =>
      files("read", (native) =>
        native.readAsStringAsync(uri, { encoding: "base64" })
      ).pipe(
        Effect.flatMap((contents) =>
          Base64.decode(contents).pipe(
            Effect.fromResult,
            Effect.mapError((cause) =>
              NativeError.make({
                module: "ExponentFileSystem",
                method: "read",
                cause,
              })
            )
          )
        )
      ),
    remove,
    makeDirectory: (uri) =>
      files("makeDirectory", (native) =>
        native.makeDirectoryAsync(uri, { intermediates: true })
      ),
    move: (from, to) =>
      files("move", (native) => native.moveAsync({ from, to })),
    download,
  })
);

/** What a test's phone holds, and what a server sends it. */
export interface TestFiles {
  readonly entries?: Map<string, Uint8Array>;
  readonly serve?: (download: Download) => {
    readonly status: number;
    readonly contents: Uint8Array;
  };
}

/** Keeps files in memory, for a test. Every folder is there already. */
export const layerTest = ({
  entries = new Map(),
  serve = () => ({ status: 404, contents: new Uint8Array() }),
}: TestFiles = {}): Layer.Layer<Files> => {
  const read = (uri: string) =>
    Effect.suspend(() => {
      const contents = entries.get(uri);

      return contents === undefined
        ? Effect.fail(
            NativeError.make({
              module: "ExponentFileSystem",
              method: "read",
              cause: "no such file",
            })
          )
        : Effect.succeed(contents);
    });

  const removeAll = (uri: string) =>
    Effect.sync(() => {
      for (const entry of entries.keys()) {
        if (entry === uri || Str.startsWith(entry, folder(uri))) {
          entries.delete(entry);
        }
      }
    });

  return Layer.succeed(
    Files,
    Files.of({
      documents: Effect.succeed("file:///documents/"),
      cache: Effect.succeed("file:///cache/"),
      write: (uri, contents) =>
        Effect.sync(
          () =>
            void entries.set(
              uri,
              Predicate.isString(contents)
                ? new TextEncoder().encode(contents)
                : contents
            )
        ),
      read,
      remove: removeAll,
      makeDirectory: () => Effect.void,
      move: (from, to) =>
        Effect.flatMap(read(from), (contents) =>
          Effect.sync(() => {
            entries.set(to, contents);
            entries.delete(from);
          })
        ),
      download: (request) =>
        Stream.fromEffect(
          Effect.suspend(() => {
            const { status, contents } = serve(request);

            if (status !== 200) {
              return Effect.fail(DownloadRefused.make({ status }));
            }

            entries.set(request.to, contents);

            return Effect.succeed({
              bytes: contents.length,
              total: contents.length,
            });
          })
        ),
    })
  );
};
