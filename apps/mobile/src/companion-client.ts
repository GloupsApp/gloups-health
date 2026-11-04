import { createCompanionClient } from "@gloups/contracts/client";

import { apiUrl, authClient, captureAccountSession } from "./auth-client";
import { observedFetch } from "./telemetry";

export type CompanionClient = ReturnType<typeof createCompanionClient>;

export const companionClient = createCompanionClient(
  apiUrl,
  () => authClient.getCookie(),
  { fetch: observedFetch }
);

export const openCompanionSession = async (
  accountId: string,
  signal: AbortSignal
) => {
  const assertCurrent = await captureAccountSession(accountId, signal);

  const client = createCompanionClient(apiUrl, assertCurrent, {
    fetch: observedFetch,
  });

  return { assertCurrent, client };
};
