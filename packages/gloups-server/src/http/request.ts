import { promisify } from 'node:util';
import { brotliDecompress, gunzip, inflate } from 'node:zlib';
import { ByteSize, Cause, Effect } from 'effect';
import { HttpServerError, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { HttpApiError } from 'effect/http-api';
import { BadRequestException, HttpException } from './errors';

const bodyLimit = ByteSize.mebibytes(8);
const decompressors = {
  br: promisify(brotliDecompress),
  deflate: promisify(inflate),
  gzip: promisify(gunzip),
};

function bodyTooLarge(): HttpException {
  return new HttpException({ statusCode: 413, message: 'request entity too large' }, 413);
}

interface ParsedBody {
  /** The body as JSON, undefined when there is none or it is not JSON. */
  readonly value: unknown;
  /** The same body, inflated, to hand on to whatever decodes it next. */
  readonly text: string | undefined;
}

const noBody: ParsedBody = { value: undefined, text: undefined };

export function parseBody(request: HttpServerRequest.HttpServerRequest) {
  const contentType = request.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') return Effect.succeed(noBody);
  const encoding = request.headers['content-encoding']?.toLowerCase() ?? 'identity';
  if (encoding !== 'identity' && encoding !== 'br' && encoding !== 'deflate' && encoding !== 'gzip') {
    return Effect.fail(
      new HttpException({ statusCode: 415, message: `unsupported content encoding "${encoding}"` }, 415),
    );
  }

  return request.arrayBuffer.pipe(
    Effect.provideService(HttpServerRequest.MaxBodySize, bodyLimit),
    Effect.mapError(({ reason }) => {
      if (reason instanceof HttpServerError.RequestParseError && reason.reason === 'BodyTooLarge') {
        return bodyTooLarge();
      }
      return new BadRequestException('invalid_body');
    }),
    Effect.flatMap((bytes) =>
      encoding === 'identity'
        ? Effect.succeed(Buffer.from(bytes))
        : Effect.tryPromise({
            try: () =>
              decompressors[encoding](Buffer.from(bytes), { maxOutputLength: Number(bodyLimit) }),
            catch: (error) =>
              error instanceof RangeError && 'code' in error && error.code === 'ERR_BUFFER_TOO_LARGE'
                ? bodyTooLarge()
                : new BadRequestException('invalid_body'),
          }),
    ),
    Effect.flatMap((bytes) =>
      Effect.try({
        try: (): ParsedBody => {
          if (bytes.length === 0) return noBody;
          const text = new TextDecoder().decode(bytes);
          const value: unknown = JSON.parse(text);
          if (value === null || typeof value !== 'object') throw new BadRequestException('invalid_body');
          return { value, text };
        },
        catch: () => new BadRequestException('invalid_body'),
      }),
    ),
  );
}

export function toResponse(value: unknown, status: number) {
  if (HttpServerResponse.isHttpServerResponse(value)) return Effect.succeed(value);
  if (status === 204 || value === undefined) return Effect.succeed(HttpServerResponse.empty({ status }));
  return HttpServerResponse.json(value, { status });
}

/** What an endpoint answers while its schema does not yet describe the response. */
export function respond(value: unknown, status = 200) {
  return value === undefined
    ? HttpServerResponse.empty({ status })
    : HttpServerResponse.jsonUnsafe(value, { status });
}

const decodeFailure = {
  Headers: 'invalid_body',
  Params: 'invalid_parameter',
  Payload: 'invalid_body',
  Query: 'invalid_query',
} as const;

function httpFailure(error: unknown): HttpException | undefined {
  if (error instanceof HttpException) return error;
  if (!HttpApiError.HttpApiSchemaError.is(error)) return undefined;
  if (error.kind === 'Body' || error.kind === 'ResponseHeaders') return undefined;
  return new BadRequestException(decodeFailure[error.kind]);
}

/** Every failure leaves here, so the app reads one shape of error whatever the route. */
export function failureResponse(cause: Cause.Cause<unknown>, method: string, route: string) {
  if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt;
  const failure = httpFailure(Cause.squash(cause));
  if (failure !== undefined) {
    return Effect.succeed(
      HttpServerResponse.jsonUnsafe(failure.getResponse(), { status: failure.getStatus() }),
    );
  }
  return Effect.logError('Unhandled HTTP request failure').pipe(
    Effect.annotateLogs({ method, route }),
    Effect.as(
      HttpServerResponse.jsonUnsafe({ statusCode: 500, message: 'Internal server error' }, { status: 500 }),
    ),
  );
}
