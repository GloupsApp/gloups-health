import type { MobileTelemetryEvent } from "@gloups/shared/contracts";

export const telemetryOutcome = (
  code?: string
): MobileTelemetryEvent["outcome"] => {
  switch (code) {
    case "PROVIDER_CANCELLED":
    case "ACCESS_DENIED": {
      return "cancelled";
    }

    case "SESSION_RETIRED": {
      return "session_retired";
    }

    case "INVALID_EMAIL_OR_PASSWORD":
    case "EMAIL_NOT_VERIFIED": {
      return "unauthenticated";
    }

    default: {
      return "error";
    }
  }
};
