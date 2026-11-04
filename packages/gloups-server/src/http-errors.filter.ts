import { randomUUID } from "node:crypto";

import { AccountAccessError } from "@accounts/public";
import { CompanionError } from "@companion/public";
import { apiErrorSchema } from "@gloups/shared/contracts";
import type { ApiErrorCode } from "@gloups/shared/contracts";
import { BadRequestException, HttpException } from "@nestjs/common";
import type { ExceptionFilter } from "@nestjs/common";
import type { NodeResponse } from "@nestjs/platform-node";
import type { OperationalTelemetry } from "@observability/operational-telemetry.port";
import { ZodError, z } from "zod";

const responseRequestId = (response: NodeResponse) => {
  const existing = z.uuid().safeParse(response.getHeader("x-request-id"));
  const requestId = existing.success ? existing.data : randomUUID();
  response.setHeader("x-request-id", requestId);

  return requestId;
};

export const sendError = (
  response: NodeResponse,
  status: number,
  code: ApiErrorCode
) => {
  response.status(status).json(
    apiErrorSchema.parse({
      error: { code, requestId: responseRequestId(response) },
    })
  );
};

const normalizeHttpError = (
  cause: unknown,
  response: NodeResponse
): HttpException => {
  let status = 503;
  let code: ApiErrorCode = "SERVICE_UNAVAILABLE";

  if (cause instanceof AccountAccessError) {
    ({ code } = cause);
    status = code === "AUTH_REQUIRED" ? 401 : 403;
  } else if (cause instanceof CompanionError) {
    switch (cause.code) {
      case "NOT_FOUND": {
        ({ code } = cause);
        status = 404;
        break;
      }

      case "STORAGE_REQUIRED": {
        ({ code } = cause);
        status = 403;
        break;
      }

      case "COMMAND_CONFLICT":
      case "REVISION_CONFLICT": {
        ({ code } = cause);
        status = 409;
        break;
      }

      default: {
        const unhandled: never = cause.code;

        return unhandled;
      }
    }
  } else if (
    cause instanceof ZodError ||
    cause instanceof BadRequestException
  ) {
    status = 400;
    code = "INVALID_REQUEST";
  } else if (cause instanceof HttpException && cause.getStatus() === 404) {
    status = 404;
    code = "NOT_FOUND";
  } else if (cause instanceof HttpException && cause.getStatus() === 413) {
    status = 413;
    code = "INVALID_REQUEST";
    response.setHeader("Connection", "close");
  }

  return new HttpException(
    apiErrorSchema.parse({
      error: { code, requestId: responseRequestId(response) },
    }),
    status
  );
};

export const httpErrors = (
  telemetry: OperationalTelemetry
): ExceptionFilter<unknown> => ({
  catch(cause, host) {
    const response = host.switchToHttp().getResponse<NodeResponse>();
    const error = normalizeHttpError(cause, response);

    if (error.getStatus() === 503) {
      telemetry.failure("api", cause instanceof Error ? cause : undefined);
    }

    response.status(error.getStatus()).json(error.getResponse());
  },
});
