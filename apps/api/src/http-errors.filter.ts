import { randomUUID } from "node:crypto";

import { AccountAccessError } from "@accounts/public";
import { apiErrorSchema } from "@gloups/contracts";
import type { ApiErrorCode } from "@gloups/contracts";
import { BadRequestException, HttpException } from "@nestjs/common";
import type { ArgumentsHost, ExceptionFilter } from "@nestjs/common";
import type { NodeResponse } from "@nestjs/platform-node";
import { ZodError } from "zod";

const httpError = (status: number, code: ApiErrorCode) =>
  new HttpException(
    apiErrorSchema.parse({ error: { code, requestId: randomUUID() } }),
    status
  );

const normalizeHttpError = (cause: unknown): HttpException => {
  if (cause instanceof AccountAccessError) {
    return httpError(cause.code === "AUTH_REQUIRED" ? 401 : 403, cause.code);
  }

  if (cause instanceof ZodError || cause instanceof BadRequestException) {
    return httpError(400, "INVALID_REQUEST");
  }

  if (cause instanceof HttpException && cause.getStatus() === 404) {
    return httpError(404, "NOT_FOUND");
  }

  return httpError(503, "SERVICE_UNAVAILABLE");
};

export const httpErrors = {
  catch(cause: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<NodeResponse>();
    const error = normalizeHttpError(cause);

    response.status(error.getStatus()).json(error.getResponse());
  },
} satisfies ExceptionFilter<unknown>;
