import { mobileTelemetryEventSchema } from "@gloups/shared/contracts";
import { sourceLocation } from "@observability/failure-location";
import { httpMethod, httpRoute } from "@observability/http-route";
import { z } from "zod";

export const operationalEvent = z.enum([
  "API_STARTED",
  "API_FAILURE",
  "AUTHENTICATION_FAILURE",
  "API_STARTUP_FAILED",
  "HTTP_COMPLETED",
  "HTTP_ABORTED",
  "DEPENDENCY_COMPLETED",
  "AUTH_EMAIL_DELIVERY_FAILED",
  "MOBILE_EVENT",
  "TRACE_EXPORT_SHUTDOWN_FAILED",
]);

export const databaseCode = z.enum([
  "08000",
  "08001",
  "08003",
  "08004",
  "08006",
  "08007",
  "08P01",
  "23502",
  "23503",
  "23505",
  "23514",
  "40001",
  "40P01",
  "53300",
  "53400",
  "57014",
  "57P01",
  "57P02",
  "57P03",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
]);

const mobile = mobileTelemetryEventSchema.shape;

// Strip unknown keys and reject invalid values individually. All accepted fields
// are bounded scalars; raw messages, request objects and exception text have no field.
export const operationalLogFields = z.object({
  component: z
    .enum(["api", "authentication", "startup", "framework"])
    .optional()
    .catch(undefined),
  count: mobile.count.catch(undefined),
  database_code: databaseCode.optional().catch(undefined),
  dependency: z.literal("email").optional().catch(undefined),
  duration_seconds: z
    .number()
    .finite()
    .nonnegative()
    .optional()
    .catch(undefined),
  error_kind: z
    .enum([
      "timeout",
      "type_error",
      "range_error",
      "unexpected",
      "initialization",
    ])
    .optional()
    .catch(undefined),
  method: z.string().transform(httpMethod).optional().catch(undefined),
  mobile_name: mobile.name.optional().catch(undefined),
  mobile_release: mobile.release.optional().catch(undefined),
  mobile_timestamp: mobile.timestamp.optional().catch(undefined),
  operation: z
    .union([mobile.operation, z.enum(["verification", "password-reset"])])
    .optional()
    .catch(undefined),
  outcome: z
    .union([mobile.outcome, z.enum(["completed", "aborted"])])
    .optional()
    .catch(undefined),
  platform: mobile.platform.optional().catch(undefined),
  provider: z.enum(["http", "resend"]).optional().catch(undefined),
  related_request_id: z.uuid().optional().catch(undefined),
  request_id: z.uuid().optional().catch(undefined),
  route: z
    .string()
    .transform((value) =>
      value === "/api/auth/callback/:provider" ||
      value === "/api/auth/reset-password/:token"
        ? value
        : httpRoute(value)
    )
    .optional()
    .catch(undefined),
  source_column: sourceLocation.shape.source_column.optional().catch(undefined),
  source_file: sourceLocation.shape.source_file.optional().catch(undefined),
  source_line: sourceLocation.shape.source_line.optional().catch(undefined),
  status_code: z.number().int().min(100).max(599).optional().catch(undefined),
});

export type OperationalLogFields = z.infer<typeof operationalLogFields>;

export type OperationalEvent = OperationalLogFields & {
  event: z.infer<typeof operationalEvent>;
  level: "info" | "warn" | "error";
};
