import type { MobileTelemetryEvent } from "@gloups/shared/contracts";

import { telemetryNow } from "./telemetry-clock";

type Operation = MobileTelemetryEvent["operation"];

type Outcome = MobileTelemetryEvent["outcome"];

export type TelemetryFetch = (
  ...args: Parameters<typeof fetch>
) => ReturnType<typeof fetch>;

const requestId = (value: string | null) =>
  value && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu.test(value)
    ? value
    : undefined;

const operations = new Map<string, Operation>(
  Object.entries({
    "/api/auth/get-session": "account_refresh",
    "/api/auth/link-social": "provider_link",
    "/api/auth/methods": "methods_load",
    "/api/auth/methods/password": "methods_password",
    "/api/auth/methods/unlink": "methods_unlink",
    "/api/auth/providers": "providers_load",
    "/api/auth/request-password-reset": "auth_recover",
    "/api/auth/reset-password": "auth_reset_password",
    "/api/auth/revoke-sessions": "sessions_revoke",
    "/api/auth/send-verification-email": "auth_verify_email",
    "/api/auth/sign-in/email": "auth_sign_in",
    "/api/auth/sign-in/social": "provider_sign_in",
    "/api/auth/sign-out": "sign_out_remote",
    "/api/auth/sign-up/email": "auth_sign_up",
    "/api/me": "account_refresh",
  } satisfies Record<string, Operation>)
);

export interface ObservedFetchOptions {
  fetch: TelemetryFetch;
  origin: string;
  record: (
    name: MobileTelemetryEvent["name"],
    operation: Operation,
    outcome: Outcome,
    durationMs?: number,
    requestId?: string
  ) => void;
}

const httpOutcome = (status: number): Outcome => {
  if (status >= 500) {
    return "http_5xx";
  }

  if (status >= 400) {
    return "http_4xx";
  }

  return status >= 300 ? "http_3xx" : "http_2xx";
};

export const createObservedFetch = ({
  fetch: send,
  origin,
  record,
}: ObservedFetchOptions): TelemetryFetch => {
  const safeRecord: ObservedFetchOptions["record"] = (...args) => {
    try {
      record(...args);
    } catch {
      // Observation must never turn a successful request into an application failure.
    }
  };

  return async (input, init) => {
    // Resolve only the allowlisted operation. The URL itself never leaves memory.
    let operation: Operation | undefined;

    try {
      const url = new URL(input instanceof Request ? input.url : String(input));

      if (url.origin === origin) {
        operation = operations.get(url.pathname);
      }
    } catch {
      // The caller's fetch remains responsible for reporting invalid requests.
    }

    const started = telemetryNow();

    try {
      const response = await send(input, init);

      if (operation) {
        const outcome = httpOutcome(response.status);

        safeRecord(
          "http",
          operation,
          outcome,
          telemetryNow() - started,
          requestId(response.headers.get("x-request-id"))
        );
      }

      return response;
    } catch (error) {
      if (operation) {
        const signal =
          init?.signal ?? (input instanceof Request ? input.signal : null);

        safeRecord(
          "http",
          operation,
          signal?.aborted ? "cancelled" : "network_error",
          telemetryNow() - started
        );
      }

      throw error;
    }
  };
};
