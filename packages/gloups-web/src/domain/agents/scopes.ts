import type { AgentScope } from "@gloups/contracts";
import { AGENT_SCOPES, OFFLINE_ACCESS } from "@gloups/contracts";
import { Array as Arr, Function, String as Str } from "effect";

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
    detail: "Meals, calories and macros, with each day's totals and targets.",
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
  const asked = new Set(Str.split(scope ?? "", " "));

  return Arr.filter(AGENT_SCOPES, (name) => asked.has(name));
};

/** The scope string to send back: what the person kept, plus staying connected if it was asked. */
export const grantedScope: {
  (scope: string | null): (kept: readonly AgentScope[]) => string;
  (kept: readonly AgentScope[], scope: string | null): string;
} = Function.dual(
  2,
  (kept: readonly AgentScope[], scope: string | null): string => {
    const offline = Str.split(scope ?? "", " ").includes(OFFLINE_ACCESS);

    return Arr.join([...kept, ...(offline ? [OFFLINE_ACCESS] : [])], " ");
  }
);

/** Where an agent says it lives, as a bare host. It is the agent's own word, like its name. */
export const hostOf = (uri: string | null | undefined) =>
  uri !== null && uri !== undefined && URL.canParse(uri)
    ? new URL(uri).host
    : null;

/** Whose addresses stay on the computer that asks. */
const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

/**
 * Where the access goes once it is allowed: a site, by its host, or an app on
 * this device, which has none. The API checked the address against the agent's
 * registration and signed it, so unlike the rest of what an agent says, this
 * is a fact. Null when it is no address.
 */
export const destinationOf = (redirectUri: string | null) => {
  if (redirectUri === null || !URL.canParse(redirectUri)) {
    return null;
  }

  const { host, hostname, protocol } = new URL(redirectUri);
  const isSite =
    (protocol === "https:" || protocol === "http:") &&
    !Arr.contains(LOOPBACK, hostname);

  return { host: isSite ? host : null };
};

const bare = Str.replace(/^www\./u, "");

/** Whether the access goes to another site than the one the agent says it is. */
export const goesElsewhere = ({
  claimed,
  sentTo,
}: {
  readonly claimed: string | null;
  readonly sentTo: string | null;
}) => sentTo !== null && claimed !== null && bare(sentTo) !== bare(claimed);
