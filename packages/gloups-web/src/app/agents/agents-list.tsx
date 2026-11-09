"use client";

import { useAtom, useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { Exit } from "effect";
import { AsyncResult } from "effect/reactivity";
import { SparklesIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import type { ConnectedAgent } from "@/lib/atoms";
import { connectedAgents, disconnect, signOut } from "@/lib/atoms";
import { API_URL } from "@/lib/config";
import { failureCode, messageFor } from "@/lib/messages";
import { SCOPE_COPY } from "@/lib/scopes";

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** Where an assistant says it lives, as a host, so a look-alike name cannot hide it. */
const hostOf = (uri: string | null) => {
  if (uri === null) {
    return null;
  }

  try {
    return new URL(uri).host;
  } catch {
    return null;
  }
};

const AgentRow = ({
  agent,
  busy,
  onDisconnect,
}: {
  agent: ConnectedAgent;
  busy: boolean;
  onDisconnect: (agent: ConnectedAgent) => void;
}) => {
  const host = hostOf(agent.uri);
  // Asked once more on the row itself, so a stray click sends no one away.
  const [asking, setAsking] = useState(false);

  return (
    <li className="flex items-start gap-3 py-4">
      <span className="bg-secondary mt-0.5 grid size-9 shrink-0 place-content-center rounded-xl">
        <SparklesIcon className="text-muted-foreground size-4" aria-hidden />
      </span>
      <span className="grid flex-1 gap-1">
        <span className="font-medium">{agent.name}</span>
        <span className="text-muted-foreground text-sm">
          {[host, `connected ${DAY.format(new Date(agent.connectedAt))}`]
            .filter((part) => part !== null)
            .join(" · ")}
        </span>
        <span className="text-muted-foreground text-sm">
          {agent.scopes.map((scope) => SCOPE_COPY[scope].title).join(", ")}
        </span>
        {asking && (
          <span className="mt-2 flex flex-wrap items-center gap-2">
            <span className="basis-full text-sm">It loses access at once.</span>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => onDisconnect(agent)}
            >
              Disconnect
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => setAsking(false)}
            >
              Keep
            </Button>
          </span>
        )}
      </span>
      {asking ? null : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => setAsking(true)}
        >
          Disconnect
        </Button>
      )}
    </li>
  );
};

export const AgentsList = () => {
  const router = useRouter();
  const agents = useAtomValue(connectedAgents);
  const refresh = useAtomRefresh(connectedAgents);
  const [leaving, leave] = useAtom(disconnect, { mode: "promiseExit" });
  const [, signOutNow] = useAtom(signOut, { mode: "promiseExit" });
  const busy = AsyncResult.isWaiting(leaving);
  const refused = failureCode(agents);

  const onDisconnect = async (agent: ConnectedAgent) => {
    await leave(agent.clientId);
    refresh();
  };

  const onSignOut = async () => {
    const exit = await signOutNow();

    if (Exit.isSuccess(exit)) {
      router.push("/sign-in");
    }
  };

  if (refused === "SIGNED_OUT") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Connected assistants</CardTitle>
          <CardDescription>{messageFor(refused)}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild className="w-full">
            <Link href="/sign-in">Sign in</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Connected assistants</CardTitle>
        <CardDescription>
          The AI assistants you let into your Gloups. Each one reaches only what
          you allowed, and never your email.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {AsyncResult.isInitial(agents) && (
          <p className="text-muted-foreground text-sm">Loading…</p>
        )}
        {refused !== null && (
          <p role="alert" className="text-destructive text-sm">
            {messageFor(refused)}
          </p>
        )}
        {failureCode(leaving) !== null && (
          <p role="alert" className="text-destructive text-sm">
            {messageFor(failureCode(leaving) ?? "UNKNOWN")}
          </p>
        )}
        {AsyncResult.isSuccess(agents) && agents.value.length === 0 && (
          <div className="grid gap-2 text-sm">
            <p className="text-muted-foreground">
              No assistant yet. In your assistant, add a connector with this
              address. It will send you here to sign in and choose what it may
              do.
            </p>
            <code className="bg-secondary rounded-xl px-3 py-2 break-all select-all">
              {`${API_URL}/mcp`}
            </code>
          </div>
        )}
        {AsyncResult.isSuccess(agents) && agents.value.length > 0 && (
          <ul className="divide-border divide-y">
            {agents.value.map((agent) => (
              <AgentRow
                key={agent.clientId}
                agent={agent}
                busy={busy}
                onDisconnect={onDisconnect}
              />
            ))}
          </ul>
        )}
      </CardContent>
      <Separator />
      <CardFooter className="text-muted-foreground justify-between text-sm">
        Disconnecting ends its access at once.
        <Button
          type="button"
          variant="link"
          className="h-auto px-0"
          onClick={onSignOut}
        >
          Sign out
        </Button>
      </CardFooter>
    </Card>
  );
};
