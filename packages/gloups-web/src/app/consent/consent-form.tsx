"use client";

import { useAtom, useAtomValue } from "@effect/atom-react";
import type { AgentScope } from "@gloups/contracts";
import { AsyncResult } from "effect/reactivity";
import { PencilIcon, EyeIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { decide, publicClient } from "@/lib/atoms";
import { failureCode, messageFor } from "@/lib/messages";
import { SCOPE_COPY, grantedScope, requestedScopes } from "@/lib/scopes";

/** Where an agent says it lives, shown as a host so a look-alike name cannot hide it. */
const hostOf = (uri: string | undefined) => {
  if (uri === undefined) {
    return null;
  }

  try {
    return new URL(uri).host;
  } catch {
    return null;
  }
};

export const ConsentForm = () => {
  const params = useSearchParams();
  const clientId = params.get("client_id") ?? "";
  const scope = params.get("scope");
  const asked = requestedScopes(scope);
  const [kept, setKept] = useState<readonly AgentScope[]>(asked);
  const client = useAtomValue(publicClient(clientId));
  const [answer, send] = useAtom(decide, { mode: "promiseExit" });
  const busy = AsyncResult.isWaiting(answer) || AsyncResult.isSuccess(answer);

  if (clientId === "") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Nothing to connect</CardTitle>
          <CardDescription>
            Open this page from the assistant you want to connect.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const name = AsyncResult.isSuccess(client)
    ? (client.value.client_name ?? "An assistant")
    : "An assistant";

  const host = AsyncResult.isSuccess(client)
    ? hostOf(client.value.client_uri)
    : null;

  const refused = failureCode(answer);

  const toggle = (scopeName: AgentScope, on: boolean) =>
    setKept((current) =>
      on
        ? asked.filter((s) => s === scopeName || current.includes(s))
        : current.filter((s) => s !== scopeName)
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{name} wants to connect to your Gloups</CardTitle>
        <CardDescription>
          {host === null
            ? "It did not say where it comes from."
            : `It says it comes from ${host}.`}{" "}
          Only allow it if you trust it with your food and weight data.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <fieldset className="grid gap-3" disabled={busy}>
          <legend className="mb-1 text-sm font-medium">It asks to</legend>
          {asked.map((scopeName) => {
            const copy = SCOPE_COPY[scopeName];
            const Icon = copy.writes ? PencilIcon : EyeIcon;

            return (
              <Label
                key={scopeName}
                htmlFor={scopeName}
                className="border-border bg-background items-start gap-3 rounded-2xl border p-3.5 font-normal"
              >
                <Checkbox
                  id={scopeName}
                  checked={kept.includes(scopeName)}
                  onCheckedChange={(checked) =>
                    toggle(scopeName, checked === true)
                  }
                  className="mt-0.5"
                />
                <span className="grid gap-1">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Icon
                      className="text-muted-foreground size-3.5"
                      aria-hidden
                    />
                    {copy.title}
                  </span>
                  <span className="text-muted-foreground">{copy.detail}</span>
                </span>
              </Label>
            );
          })}
        </fieldset>
        <p className="text-muted-foreground text-xs leading-relaxed">
          What you allow leaves Gloups for {name} and the AI service behind it,
          which handles it under its own terms. Gloups never shares your email,
          and you can disconnect it at any time from my.gloups.app/agents or the
          app.
        </p>
        {refused !== null && (
          <p role="alert" className="text-destructive text-sm">
            {messageFor(refused)}
          </p>
        )}
      </CardContent>
      <CardFooter className="flex-col-reverse gap-3 sm:flex-row">
        <Button
          type="button"
          variant="outline"
          className="w-full sm:flex-1"
          disabled={busy}
          onClick={async () => {
            await send({ accept: false });
          }}
        >
          Don’t allow
        </Button>
        <Button
          type="button"
          className="w-full sm:flex-1"
          disabled={busy || kept.length === 0}
          onClick={async () => {
            await send({ accept: true, scope: grantedScope(kept, scope) });
          }}
        >
          Allow
        </Button>
      </CardFooter>
    </Card>
  );
};
