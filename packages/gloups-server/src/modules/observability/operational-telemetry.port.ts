import type { IncomingMessage, ServerResponse } from "node:http";

import type { MobileTelemetryEvent } from "@gloups/shared/contracts";

export interface DependencyObservation {
  dependency: "email";
  operation: "verification" | "password-reset";
  provider: "http" | "resend";
}

export interface FailureObservation {
  component: "api" | "authentication" | "startup";
  error_kind: "timeout" | "type_error" | "range_error" | "unexpected";
}

export abstract class OperationalTelemetry {
  abstract observe(
    request: IncomingMessage,
    response: ServerResponse,
    next: () => void
  ): void;
  abstract requestId(): string;
  abstract failure(
    component: "api" | "authentication" | "startup",
    error?: Error
  ): void;
  abstract started(): void;
  abstract dependency<T>(
    observation: DependencyObservation,
    action: () => Promise<T>
  ): Promise<T>;
  abstract recordMobile(events: readonly MobileTelemetryEvent[]): void;
}
