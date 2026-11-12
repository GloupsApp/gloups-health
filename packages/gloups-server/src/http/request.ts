import { promisify } from 'node:util';
import { brotliDecompress, gunzip, inflate } from 'node:zlib';
import { ByteSize, Cause, Effect, Schema } from 'effect';
import { HttpServerError, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { HttpApiError } from 'effect/http-api';
import { recordFailure } from '../observability/operations';
import { AccountGone } from '../shared/domain/refusals';
import { BadRequest, PayloadTooLarge, UnsupportedEncoding } from './errors';
import { fromJson } from '../shared/domain/json';

const bodyLimit = ByteSize.mebibytes(8);
const decompressors = {
  br: promisify(brotliDecompress),
  deflate: promisify(inflate),
  gzip: promisify(gunzip),
};

function bodyTooLarge() {
  return new PayloadTooLarge({ message: 'request entity too large' });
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
      new UnsupportedEncoding({ message: `unsupported content encoding "${encoding}"` }),
    );
  }

  return request.arrayBuffer.pipe(
    Effect.provideService(HttpServerRequest.MaxBodySize, bodyLimit),
    Effect.mapError(({ reason }) => {
      if (reason instanceof HttpServerError.RequestParseError && reason.reason === 'BodyTooLarge') {
        return bodyTooLarge();
      }
      return invalidBody;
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
                : invalidBody,
          }),
    ),
    Effect.flatMap((bytes): Effect.Effect<ParsedBody, typeof invalidBody> => {
      if (bytes.length === 0) return Effect.succeed(noBody);
      const text = new TextDecoder().decode(bytes);
      return fromJson(text).pipe(
        Effect.mapError(() => invalidBody),
        Effect.flatMap((value) =>
          value === null || typeof value !== 'object' ? Effect.fail(invalidBody) : Effect.succeed({ value, text }),
        ),
      );
    }),
  );
}

const invalidBody = new BadRequest({ message: 'invalid_body' });

/**
 * What is left once an endpoint's own failures have been declared: a body that
 * does not fit is the app's to fix, an account gone mid-request reads as signed
 * out, and anything else is ours and is logged.
 */
export function settleFailure<E>(cause: Cause.Cause<E>, method: string, route: string) {
  if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt;
  const failure = Cause.squash(cause);
  if (HttpApiError.HttpApiSchemaError.is(failure) && failure.kind !== 'Body' && failure.kind !== 'ResponseHeaders') {
    return Effect.fail(invalidBody);
  }
  if (Schema.is(AccountGone)(failure)) {
    return Effect.succeed(
      HttpServerResponse.jsonUnsafe(
        { statusCode: 401, message: 'user_no_longer_exists', error: 'Unauthorized' },
        { status: 401 },
      ),
    );
  }
  if (Cause.hasFails(cause) && !HttpApiError.HttpApiSchemaError.is(failure)) return Effect.failCause(cause);
  return Effect.logError('Unhandled HTTP request failure').pipe(
    Effect.annotateLogs({ method, route }),
    Effect.andThen(recordFailure('http', cause)),
    Effect.as(
      HttpServerResponse.jsonUnsafe({ statusCode: 500, message: 'Internal server error' }, { status: 500 }),
    ),
  );
}
