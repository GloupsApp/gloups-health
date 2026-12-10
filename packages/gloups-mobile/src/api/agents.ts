import type { AgentScope } from "@gloups/contracts";

import { t } from "@/i18n";

import { apiFetch, BASE_URL } from "./client";

/** An assistant this person connected to their account, as the server lists it. */
export interface ConnectedAgent {
  readonly clientId: string;
  readonly name: string;
  readonly uri: string | null;
  readonly icon: string | null;
  readonly scopes: readonly AgentScope[];
  readonly connectedAt: string;
}

/** Where each permission's words live; a scope's colon would read as a namespace. */
const SCOPE_KEYS = {
  "body:read": "bodyRead",
  "body:write": "bodyWrite",
  "meals:read": "mealsRead",
  "meals:write": "mealsWrite",
  "plan:read": "planRead",
  "plan:write": "planWrite",
} as const satisfies Record<AgentScope, string>;

/** What a permission lets an assistant do, in the app's words. */
export const scopeLabel = (scope: AgentScope): string =>
  t(`account.agents.scopes.${SCOPE_KEYS[scope]}`);

/** The address an assistant adds Gloups with. */
export const MCP_URL = `${BASE_URL}/mcp`;

export const connectedAgents = async (): Promise<readonly ConnectedAgent[]> => {
  const { agents } = await apiFetch<{ agents: ConnectedAgent[] }>("/me/agents");

  return agents;
};

/** Ends this assistant's access at once: its grant and every token it holds. */
export const disconnectAgent = async (clientId: string): Promise<void> => {
  await apiFetch(`/me/agents/${encodeURIComponent(clientId)}`, {
    method: "DELETE",
  });
};

/** Where an assistant says it lives, as a host, so a look-alike name cannot hide it. */
export const hostOf = (uri: string | null): string | null => {
  if (uri === null) {
    return null;
  }

  try {
    return new URL(uri).host;
  } catch {
    return null;
  }
};

// Measurement only: a pull request that rebuilds the mobile bundles.
