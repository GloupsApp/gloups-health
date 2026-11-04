import type { IncomingMessage, ServerResponse } from "node:http";

import type { MobileTelemetryEvent } from "@gloups/contracts";

export interface DependencyObservation {
  dependency: "email";
  operation: "verification" | "password-reset";
  provider: "http" | "resend";
}

export interface FailureObservation {
  component: "api" | "authentication" | "startup";
  error_kind: "timeout" | "type_error" | "range_error" | "unexpected";
}

export type InferenceOutcome =
  | "empty"
  | "disabled"
  | "permission_required"
  | "storage_required"
  | "outdated"
  | "pending"
  | "interrupted"
  | "stopped"
  | "failed"
  | "account_limit"
  | "global_limit"
  | "insufficient"
  | "ready"
  | "replay";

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
  abstract recordInference(outcome: InferenceOutcome): void;
  abstract reserveInference(units: number): void;
  abstract settleInference(reserved: number, actual: number | null): void;
}
