import { Schema } from "effect";
import { HttpApiSchema } from "effect/http-api";

function problem<const Status extends number, const Label extends string>(
  status: Status,
  label: Label
) {
  return Schema.Struct({
    error: Schema.Literal(label),
    message: Schema.String,
    statusCode: Schema.Literal(status),
  }).pipe(HttpApiSchema.status(status));
}

export const BadRequest = problem(400, "Bad Request");
export const Unauthorized = problem(401, "Unauthorized");
export const NotFound = problem(404, "Not Found");

export const PayloadTooLarge = Schema.Struct({
  message: Schema.String,
  statusCode: Schema.Literal(413),
}).pipe(HttpApiSchema.status(413));

export const UnsupportedEncoding = Schema.Struct({
  message: Schema.String,
  statusCode: Schema.Literal(415),
}).pipe(HttpApiSchema.status(415));

export const InternalServerError = Schema.Struct({
  message: Schema.String,
  statusCode: Schema.Literal(500),
}).pipe(HttpApiSchema.status(500));

export const invalidBody = BadRequest.make({
  error: "Bad Request",
  message: "invalid_body",
  statusCode: 400,
});

export const bodyTooLarge = PayloadTooLarge.make({
  message: "request entity too large",
  statusCode: 413,
});

export const internalError = InternalServerError.make({
  message: "Internal server error",
  statusCode: 500,
});

export function unauthorized(message: string) {
  return Unauthorized.make({ error: "Unauthorized", message, statusCode: 401 });
}

export function notFound(message: string) {
  return NotFound.make({ error: "Not Found", message, statusCode: 404 });
}
