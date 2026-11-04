import { createCompanionClient } from "@gloups/shared/contracts/client";

import { apiUrl, authClient } from "./auth-client";
import { observedFetch } from "./telemetry";

export const companionClient = createCompanionClient(
  apiUrl,
  () => authClient.getCookie(),
  { fetch: observedFetch }
);
