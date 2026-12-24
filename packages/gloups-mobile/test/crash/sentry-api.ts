import * as Credentials from "@distilled.cloud/sentry/Credentials";
// The part of Sentry's API that takes a release's symbols, on this computer: it
// keeps what it is sent, and puts a file together as Sentry does.
import { NodeHttpServer } from "@effect/platform-node";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as Record from "effect/Record";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

const ORGANIZATION = "/api/0/organizations/gloups-ai";
const TOKEN = "a-synthetic-token";
export const CHUNK_SIZE = 1000;

/** What the server holds and was asked. A test reads it, and can write to it. */
export class SentryServer extends Context.Service<
  SentryServer,
  {
    /** The chunks it holds, by checksum. */
    readonly chunks: Map<string, Uint8Array>;
    /**
     * The files it put together, by name and by the debug id given, or by
     * release for a source map.
     */
    readonly files: Map<string, Uint8Array>;
    /** The number of chunks of each request that sent some. */
    readonly sent: number[];
    /** What it refuses a file for, when it does. */
    refusal: string | null;
    /** Whether it forgets each chunk as it comes. */
    forgets: boolean;
  }
>()("@gloups/mobile/test/crash/sentry-api/SentryServer") {}

const Request = Schema.Struct({
  checksum: Schema.String,
  chunks: Schema.Array(Schema.String),
});

const Bundle = Schema.Struct({
  ...Request.fields,
  dist: Schema.String,
  projects: Schema.Tuple([Schema.Literal("gloups-mobile")]),
  version: Schema.String,
});

const DebugFiles = Schema.Record(
  Schema.String,
  Schema.Struct({
    chunks: Request.fields.chunks,
    debug_id: Schema.optionalKey(Schema.String),
    name: Schema.String,
  })
);

const checksumOf = (bytes: Uint8Array) =>
  Digest.Digest.use(({ digestHex }) => digestHex(Digest.sha1, bytes));

const assemble = Effect.fn("assemble")(function* (
  name: string,
  { checksum, chunks }: typeof Request.Type
) {
  const server = yield* SentryServer;
  const missingChunks = Arr.filter(
    chunks,
    (chunk) => !server.chunks.has(chunk)
  );

  if (Arr.isArrayNonEmpty(missingChunks)) {
    return { missingChunks, state: "not_found" };
  }

  if (server.refusal !== null) {
    return { detail: server.refusal, missingChunks, state: "error" };
  }

  // It works on a file for a while after it is asked.
  if (!server.files.has(name)) {
    const bytes = Uint8Array.from(
      Buffer.concat(
        Arr.map(chunks, (chunk) => server.chunks.get(chunk) ?? new Uint8Array())
      )
    );
    const whole = yield* checksumOf(bytes);
    server.files.set(name, bytes);

    return whole === checksum
      ? { missingChunks, state: "created" }
      : { detail: "Checksum mismatch", missingChunks, state: "error" };
  }

  return { missingChunks, state: "ok" };
});

const receive = Effect.gen(function* () {
  const server = yield* SentryServer;
  const request = yield* HttpServerRequest.HttpServerRequest;
  const web = yield* HttpServerRequest.toWeb(request);
  const form = yield* Effect.promise(() => web.formData());
  const parts = form.getAll("file") as File[];
  server.sent.push(parts.length);

  for (const part of parts) {
    const buffer = yield* Effect.promise(() => part.arrayBuffer());
    const bytes = new Uint8Array(buffer);

    if ((yield* checksumOf(bytes)) !== part.name) {
      return HttpServerResponse.empty({ status: 400 });
    }

    if (!server.forgets) {
      server.chunks.set(part.name, bytes);
    }
  }

  return HttpServerResponse.empty({ status: 200 });
});

const routes = Layer.mergeAll(
  HttpRouter.add(
    "GET",
    `${ORGANIZATION}/chunk-upload/`,
    HttpServerResponse.json({
      accept: ["debug_files", "artifact_bundles_v2"],
      chunkSize: CHUNK_SIZE,
      chunksPerRequest: 2,
      compression: ["gzip"],
      concurrency: 2,
      hashAlgorithm: "sha1",
      maxFileSize: 100 * CHUNK_SIZE,
      maxRequestSize: 10 * CHUNK_SIZE,
      url: "https://elsewhere.example.test/",
    })
  ),
  HttpRouter.add("POST", `${ORGANIZATION}/chunk-upload/`, receive),
  HttpRouter.add(
    "POST",
    `${ORGANIZATION}/artifactbundle/assemble/`,
    Effect.gen(function* () {
      const bundle = yield* HttpServerRequest.schemaBodyJson(Bundle);
      const answer = yield* assemble(
        `${bundle.version} (${bundle.dist})`,
        bundle
      );

      return yield* HttpServerResponse.json(answer);
    })
  ),
  HttpRouter.add(
    "POST",
    "/api/0/projects/gloups-ai/gloups-mobile/files/difs/assemble/",
    Effect.gen(function* () {
      const files = yield* HttpServerRequest.schemaBodyJson(DebugFiles);
      const answers = yield* Effect.forEach(
        Record.toEntries(files),
        ([checksum, { chunks, debug_id, name }]) =>
          Effect.map(
            assemble(
              Arr.join(
                Arr.filter([name, debug_id], Predicate.isNotUndefined),
                " "
              ),
              { checksum, chunks }
            ),
            (answer) => [checksum, answer] as const
          ),
        { concurrency: 1 }
      );

      return yield* HttpServerResponse.json(Record.fromEntries(answers));
    })
  )
);

const authorized = HttpRouter.middleware(
  (handler) =>
    Effect.flatMap(HttpServerRequest.HttpServerRequest, ({ headers }) =>
      headers["authorization"] === `Bearer ${TOKEN}`
        ? handler
        : Effect.succeed(HttpServerResponse.empty({ status: 401 }))
    ),
  { global: true }
);

const credentials = Effect.gen(function* () {
  const { address } = yield* HttpServer.HttpServer;

  return Credentials.fromApiKey({
    apiBaseUrl: `${HttpServer.formatAddress(address)}/api/0`,
    apiKey: Redacted.make(TOKEN),
  });
}).pipe(Layer.unwrap);

/** The server, and what a client needs to reach it. */
export const layer = HttpRouter.serve(Layer.provide(routes, authorized), {
  disableListenLog: true,
  disableLogger: true,
}).pipe(
  Layer.provideMerge(credentials),
  Layer.provide(NodeHttpServer.layerTest),
  Layer.provideMerge(FetchHttpClient.layer),
  Layer.provideMerge(Digest.layerWebCrypto),
  Layer.provideMerge(
    Layer.sync(SentryServer, () => ({
      chunks: new Map(),
      files: new Map(),
      forgets: false,
      refusal: null,
      sent: [],
    }))
  )
);
