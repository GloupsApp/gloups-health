import { promisify } from "node:util";
import { brotliDecompress, gunzip, inflate } from "node:zlib";

import { ByteSize, Effect, Layer } from "effect";
import { HttpServerError, HttpServerRequest } from "effect/http";
import { HttpApiError } from "effect/http-api";

import {
  bodyTooLarge,
  invalidBody,
  UnsupportedEncoding,
} from "../Definitions/ApiErrors";
import { JsonRequests } from "../Definitions/JsonRequests";

const bodyLimit = ByteSize.mebibytes(8);

const decompress = {
  br: promisify(brotliDecompress),
  deflate: promisify(inflate),
  gzip: promisify(gunzip),
};

function parseFailure(error: HttpServerError.RequestParseError) {
  return error.reason === "BodyTooLarge" ? bodyTooLarge : invalidBody;
}

const decompressRequest = Effect.fn("decompressRequest")(
  function* decompressRequest(request: HttpServerRequest.HttpServerRequest) {
    const encoding = request.headers["content-encoding"]?.toLowerCase();

    if (encoding === undefined || encoding === "identity") {
      return request;
    }

    if (encoding !== "br" && encoding !== "deflate" && encoding !== "gzip") {
      return yield* Effect.fail(
        UnsupportedEncoding.make({
          message: `unsupported content encoding "${encoding}"`,
          statusCode: 415,
        })
      );
    }

    const bytes = yield* request.arrayBuffer.pipe(
      Effect.mapError(({ reason }) =>
        reason instanceof HttpServerError.RequestParseError
          ? parseFailure(reason)
          : invalidBody
      )
    );

    const body = yield* Effect.tryPromise({
      catch: (error) =>
        error instanceof RangeError &&
        "code" in error &&
        error.code === "ERR_BUFFER_TOO_LARGE"
          ? bodyTooLarge
          : invalidBody,
      try: () =>
        decompress[encoding](Buffer.from(bytes), {
          maxOutputLength: Number(bodyLimit),
        }),
    });

    const headers = new Headers(request.headers);
    headers.delete("content-encoding");
    headers.delete("content-length");

    return HttpServerRequest.fromWeb(
      new Request(new URL(request.url, "http://localhost"), {
        body: new Uint8Array(body),
        headers,
        method: request.method,
      })
    );
  }
);

export const JsonRequestsLive = Layer.succeed(
  JsonRequests,
  (handler, { endpoint }) =>
    Effect.gen(function* JsonRequestsLive() {
      if (endpoint.payload.size === 0) {
        return yield* handler;
      }

      const request = yield* HttpServerRequest.HttpServerRequest;
      const decoded = yield* decompressRequest(request);

      return yield* Effect.provideService(
        handler,
        HttpServerRequest.HttpServerRequest,
        decoded
      );
    }).pipe(
      Effect.provideService(HttpServerRequest.MaxBodySize, bodyLimit),
      Effect.catchIf(
        (error) =>
          HttpApiError.HttpApiSchemaError.is(error) && error.kind === "Payload",
        () => Effect.fail(invalidBody)
      ),
      Effect.catchDefect((error) => {
        if (
          error instanceof HttpServerError.HttpServerError &&
          error.reason instanceof HttpServerError.RequestParseError
        ) {
          return Effect.fail(parseFailure(error.reason));
        }

        return Effect.die(error);
      })
    )
);
