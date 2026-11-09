import type { AgentScope } from "@gloups/contracts";
import { AGENT_SCOPES, OFFLINE_ACCESS } from "@gloups/contracts";

interface ScopeCopy {
  readonly title: string;
  readonly detail: string;
  readonly writes: boolean;
}

/** What each permission lets an agent do, in the person's words. */
export const SCOPE_COPY: Record<AgentScope, ScopeCopy> = {
  "body:read": {
    detail: "Your weigh-ins and how they trend.",
    title: "Read your weight",
    writes: false,
  },
  "body:write": {
    detail: "Add a weight when you tell it one.",
    title: "Record weigh-ins",
    writes: true,
  },
  "meals:read": {
    detail: "Meals, calories and macros, day by day.",
    title: "Read your meals",
    writes: false,
  },
  "meals:write": {
    detail: "Add meals for you and correct them.",
    title: "Log and change meals",
    writes: true,
  },
  "plan:read": {
    detail: "Planned meals and your shopping list.",
    title: "Read your plans",
    writes: false,
  },
  "plan:write": {
    detail: "Plan meals and edit the shopping list.",
    title: "Change your plans",
    writes: true,
  },
};

/** The permissions in a requested scope string, in a stable order, without the plumbing ones. */
export const requestedScopes = (scope: string | null) => {
  const asked = new Set((scope ?? "").split(" "));

  return AGENT_SCOPES.filter((name) => asked.has(name));
};

/** The scope string to send back: what the person kept, plus staying connected if it was asked. */
export const grantedScope = (
  kept: readonly AgentScope[],
  scope: string | null
) => {
  const offline = (scope ?? "").split(" ").includes(OFFLINE_ACCESS);

  return [...kept, ...(offline ? [OFFLINE_ACCESS] : [])].join(" ");
};
