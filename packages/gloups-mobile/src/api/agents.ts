import type { AgentScope } from '@gloups/contracts';
import { apiFetch, BASE_URL } from './client';

/** An assistant this person connected to their account, as the server lists it. */
export interface ConnectedAgent {
  readonly clientId: string;
  readonly name: string;
  readonly uri: string | null;
  readonly icon: string | null;
  readonly scopes: readonly AgentScope[];
  readonly connectedAt: string;
}

/** What each permission lets an assistant do, in the app's words. */
export const SCOPE_LABELS: Record<AgentScope, string> = {
  'meals:read': 'Lire tes repas',
  'meals:write': 'Noter et corriger tes repas',
  'body:read': 'Lire ton poids',
  'body:write': 'Noter une pesée',
  'plan:read': 'Lire tes menus et tes courses',
  'plan:write': 'Changer tes menus et tes courses',
};

/** The address an assistant adds Gloups with. */
export const MCP_URL = `${BASE_URL}/mcp`;

export async function connectedAgents(): Promise<readonly ConnectedAgent[]> {
  return (await apiFetch<{ agents: ConnectedAgent[] }>('/me/agents')).agents;
}

/** Ends this assistant's access at once: its grant and every token it holds. */
export async function disconnectAgent(clientId: string): Promise<void> {
  await apiFetch(`/me/agents/${encodeURIComponent(clientId)}`, { method: 'DELETE' });
}

/** Where an assistant says it lives, as a host, so a look-alike name cannot hide it. */
export function hostOf(uri: string | null): string | null {
  if (uri === null) return null;
  try {
    return new URL(uri).host;
  } catch {
    return null;
  }
}
