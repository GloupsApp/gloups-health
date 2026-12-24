// Gives Sentry files too large for one request: it cuts each in chunks named by
// their checksum, sends those the server lacks, and waits for the server to put
// the file together. A second run sends only what the first one did not.
import * as Sentry from "@distilled.cloud/sentry/unstable/sentry";
import * as Arr from "effect/Array";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Num from "effect/Number";
import * as Schema from "effect/Schema";

const organization_id_or_slug = "gloups-ai";
const project_id_or_slug = "gloups-mobile";

export interface SymbolFile {
  readonly name: string;
  /** For a file that does not hold its own. */
  readonly debugId?: string;
  readonly bytes: Uint8Array;
}

export class UploadError extends Schema.TaggedError<
  UploadError,
  { readonly brand: unique symbol }
>()("UploadError", {
  message: Schema.String,
}) {}

interface Chunk {
  readonly bytes: Uint8Array;
  readonly checksum: string;
}

interface Answer {
  readonly state: string;
  readonly missingChunks: readonly string[];
  readonly detail?: string | null | undefined;
}

const checksumOf = (bytes: Uint8Array) =>
  Digest.Digest.use(({ digestHex }) => digestHex(Digest.sha1, bytes));

/** How many chunks one request takes, by their number and by their size. */
const requestSize = (
  options: Sentry.GetOrganizationChunkUploadOptionsResponse
): number =>
  Num.clamp(Math.floor(options.maxRequestSize / options.chunkSize), {
    maximum: options.chunksPerRequest,
    minimum: 1,
  });

const send = Effect.fn("send")(function* (
  chunks: readonly Chunk[],
  options: Sentry.GetOrganizationChunkUploadOptionsResponse
) {
  yield* Effect.forEach(
    Arr.chunksOf(chunks, requestSize(options)),
    (batch) =>
      Sentry.uploadOrganizationChunks({
        organization_id_or_slug,
        // The client types a file as text, and sends a `File` as one.
        file: Arr.map(
          batch,
          ({ bytes, checksum }) => new File([Uint8Array.from(bytes)], checksum)
        ) as unknown as string[],
      }),
    { concurrency: options.concurrency, discard: true }
  );
});

/** Sends `file`, and waits until `assemble` tells that the server has it. */
const deliver = Effect.fn("deliver")(function* <E, R>({
  assemble,
  file,
  options,
}: {
  readonly assemble: (request: {
    readonly checksum: string;
    readonly chunks: string[];
  }) => Effect.Effect<Answer, E, R>;
  readonly file: SymbolFile;
  readonly options: Sentry.GetOrganizationChunkUploadOptionsResponse;
}) {
  const refused = (why: string) =>
    UploadError.make({ message: `${file.name}: ${why}` });

  if (file.bytes.length > options.maxFileSize) {
    return yield* refused(`${file.bytes.length} bytes is too large`);
  }

  const chunks = yield* Effect.forEach(
    Arr.makeBy(Math.ceil(file.bytes.length / options.chunkSize), (index) =>
      file.bytes.subarray(
        index * options.chunkSize,
        (index + 1) * options.chunkSize
      )
    ),
    (bytes) =>
      Effect.map(checksumOf(bytes), (checksum) => ({ bytes, checksum })),
    { concurrency: 1 }
  );
  const request = {
    checksum: yield* checksumOf(file.bytes),
    chunks: Arr.map(chunks, ({ checksum }) => checksum),
  };

  let sent = false;
  let answer = yield* assemble(request);

  while (answer.state !== "ok") {
    if (answer.state === "error") {
      return yield* refused(answer.detail ?? "refused without a reason");
    }

    const { missingChunks } = answer;

    if (Arr.isReadonlyArrayNonEmpty(missingChunks)) {
      if (sent) {
        return yield* refused("the server lost what it was sent");
      }

      yield* send(
        Arr.filter(chunks, ({ checksum }) =>
          Arr.contains(missingChunks, checksum)
        ),
        options
      );
      sent = true;
    } else {
      yield* Effect.sleep("1 second");
    }

    answer = yield* assemble(request);
  }
}, Effect.timeout("10 minutes"));

const optionsNow = Sentry.getOrganizationChunkUploadOptions({
  organization_id_or_slug,
});

/** The bundle of a release's source map, and the build it belongs to. */
export const uploadBundle = Effect.fn("uploadBundle")(function* ({
  dist,
  file,
  release,
}: {
  readonly dist: string;
  readonly file: SymbolFile;
  readonly release: string;
}) {
  const options = yield* optionsNow;

  yield* deliver({
    assemble: (request) =>
      Sentry.assembleOrganizationArtifactBundle({
        ...request,
        dist,
        organization_id_or_slug,
        projects: [project_id_or_slug],
        version: release,
      }),
    file,
    options,
  });
});

/** A dSYM's DWARF, an Android library's `.so.dbg`, or the names R8 changed. */
export const uploadDebugFile = Effect.fn("uploadDebugFile")(function* (
  file: SymbolFile
) {
  const options = yield* optionsNow;

  yield* deliver({
    assemble: ({ checksum, chunks }) =>
      Sentry.assembleProjectDebugFiles({
        body: {
          [checksum]: { chunks, debug_id: file.debugId, name: file.name },
        },
        organization_id_or_slug,
        project_id_or_slug,
      }).pipe(
        Effect.map(
          (answers): Answer =>
            answers[checksum] ?? {
              detail: "the server says nothing of it",
              missingChunks: [],
              state: "error",
            }
        )
      ),
    file,
    options,
  });
});
