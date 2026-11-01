import { randomUUID } from "node:crypto";

import { AccountAccessError } from "@accounts/public";
import { apiErrorSchema } from "@gloups/contracts";
import type { ApiErrorCode } from "@gloups/contracts";
import { Catch, HttpException } from "@nestjs/common";
import type { ArgumentsHost, ExceptionFilter } from "@nestjs/common";
import type { NodeResponse } from "@nestjs/platform-node";
import type { OperationalTelemetry } from "@observability/operational-telemetry.port";
import { ZodError, z } from "zod";

export const sendError = (
  response: NodeResponse,
  status: number,
  code: ApiErrorCode
) => {
  const requestId = z.uuid().safeParse(response.getHeader("x-request-id"));
  response.status(status).json(
    apiErrorSchema.parse({
      error: {
        code,
        requestId: requestId.success ? requestId.data : randomUUID(),
      },
    })
  );
};

@Catch()
export class HttpErrors implements ExceptionFilter {
  private readonly telemetry: OperationalTelemetry;

  constructor(telemetry: OperationalTelemetry) {
    this.telemetry = telemetry;
  }
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Nest requires this exception-filter boundary to accept any thrown value.
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<NodeResponse>();

    if (error instanceof AccountAccessError) {
      sendError(
        response,
        error.code === "AUTH_REQUIRED" ? 401 : 403,
        error.code
      );
    } else if (error instanceof ZodError) {
      sendError(response, 400, "INVALID_REQUEST");
    } else if (error instanceof HttpException && error.getStatus() === 404) {
      sendError(response, 404, "NOT_FOUND");
    } else {
      this.telemetry.failure("api", error instanceof Error ? error : undefined);
      sendError(response, 503, "SERVICE_UNAVAILABLE");
    }
  }
}
