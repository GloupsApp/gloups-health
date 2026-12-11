import { Schema, SchemaTransformation } from 'effect';
import { HttpApiSchema } from 'effect/http-api';

/*
 * What the app is told when a request is refused. Each class is what a handler
 * fails with; each `*Body` beside it is what an endpoint declares, and encodes
 * the failure as the exact JSON the app reads. Tagged schemas would add `_tag`.
 */

type Branded = { readonly brand: unique symbol };

export class BadRequest extends Schema.TaggedError<BadRequest, Branded>()('BadRequest', {
  message: Schema.String,
}) {}
export class Unauthorized extends Schema.TaggedError<Unauthorized, Branded>()('Unauthorized', {
  message: Schema.String,
}) {}
export class NotFound extends Schema.TaggedError<NotFound, Branded>()('NotFound', { message: Schema.String }) {}
export class UnprocessableEntity extends Schema.TaggedError<UnprocessableEntity, Branded>()('UnprocessableEntity', {
  message: Schema.String,
}) {}

/** Refused for a reason the app branches on, rather than one it shows. */
export class Rejected extends Schema.TaggedError<Rejected, Branded>()('Rejected', { code: Schema.String }) {}
export class Forbidden extends Schema.TaggedError<Forbidden, Branded>()('Forbidden', {
  code: Schema.String,
  resetsAt: Schema.optional(Schema.String),
}) {}
export class Unavailable extends Schema.TaggedError<Unavailable, Branded>()('Unavailable', {
  code: Schema.String,
  resetsAt: Schema.optional(Schema.String),
}) {}
export class Conflict extends Schema.TaggedError<Conflict, Branded>()('Conflict', {
  code: Schema.String,
  message: Schema.String,
}) {}

export class PayloadTooLarge extends Schema.TaggedError<PayloadTooLarge, Branded>()('PayloadTooLarge', {
  message: Schema.String,
}) {}
export class UnsupportedEncoding extends Schema.TaggedError<UnsupportedEncoding, Branded>()('UnsupportedEncoding', {
  message: Schema.String,
}) {}
export class TooManyRequests extends Schema.TaggedError<TooManyRequests, Branded>()('TooManyRequests', {
  message: Schema.String,
}) {}

function described<Failure extends { readonly message: string }>(
  failure: new (fields: { readonly message: string }) => Failure,
  statusCode: number,
  error: string,
) {
  return Schema.Struct({
    statusCode: Schema.Literal(statusCode),
    message: Schema.String,
    error: Schema.Literal(error),
  }).pipe(
    Schema.decodeTo(
      Schema.instanceOf(failure),
      SchemaTransformation.transform({
        decode: ({ message }) => new failure({ message }),
        encode: ({ message }) => ({ statusCode, message, error }),
      }),
    ),
    HttpApiSchema.status(statusCode),
  );
}

function bare<Failure extends { readonly message: string }>(
  failure: new (fields: { readonly message: string }) => Failure,
  statusCode: number,
) {
  return Schema.Struct({ statusCode: Schema.Literal(statusCode), message: Schema.String }).pipe(
    Schema.decodeTo(
      Schema.instanceOf(failure),
      SchemaTransformation.transform({
        decode: ({ message }) => new failure({ message }),
        encode: ({ message }) => ({ statusCode, message }),
      }),
    ),
    HttpApiSchema.status(statusCode),
  );
}

function timed<Failure extends { readonly code: string; readonly resetsAt?: string }>(
  failure: new (fields: { readonly code: string; readonly resetsAt?: string }) => Failure,
  statusCode: number,
) {
  return Schema.Struct({ code: Schema.String, resetsAt: Schema.optionalKey(Schema.String) }).pipe(
    Schema.decodeTo(
      Schema.instanceOf(failure),
      SchemaTransformation.transform({
        decode: (fields) => new failure(fields),
        encode: ({ code, resetsAt }) => (resetsAt === undefined ? { code } : { code, resetsAt }),
      }),
    ),
    HttpApiSchema.status(statusCode),
  );
}

export const BadRequestBody = described(BadRequest, 400, 'Bad Request');
export const UnauthorizedBody = described(Unauthorized, 401, 'Unauthorized');
export const NotFoundBody = described(NotFound, 404, 'Not Found');
export const UnprocessableEntityBody = described(UnprocessableEntity, 422, 'Unprocessable Entity');
export const PayloadTooLargeBody = bare(PayloadTooLarge, 413);
export const UnsupportedEncodingBody = bare(UnsupportedEncoding, 415);
export const TooManyRequestsBody = bare(TooManyRequests, 429);
export const ForbiddenBody = timed(Forbidden, 403);
export const UnavailableBody = timed(Unavailable, 503);

export const RejectedBody = Schema.Struct({ code: Schema.String }).pipe(
  Schema.decodeTo(
    Schema.instanceOf(Rejected),
    SchemaTransformation.transform({
      decode: ({ code }) => Rejected.make({ code }),
      encode: ({ code }) => ({ code }),
    }),
  ),
  HttpApiSchema.status(400),
);

export const ConflictBody = Schema.Struct({ code: Schema.String, message: Schema.String }).pipe(
  Schema.decodeTo(
    Schema.instanceOf(Conflict),
    SchemaTransformation.transform({
      decode: (fields) => Conflict.make(fields),
      encode: ({ code, message }) => ({ code, message }),
    }),
  ),
  HttpApiSchema.status(409),
);

/** A meal can be refused for its own reasons, or by whatever it needed from elsewhere. */
export const MealRefusals = [BadRequestBody, NotFoundBody, ForbiddenBody, UnavailableBody];

/** A refusal from another context, whichever it was. */
export const UpstreamRefusals = [ForbiddenBody, UnavailableBody];
