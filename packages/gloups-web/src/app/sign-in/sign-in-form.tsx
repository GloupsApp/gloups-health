"use client";

import { useAtom } from "@effect/atom-react";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gloups/contracts";
import { Exit } from "effect";
import { AsyncResult } from "effect/reactivity";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { signInWithPassword, signInWithProvider } from "@/lib/atoms";
import type { Credentials } from "@/lib/atoms";
import { SOCIAL_PROVIDERS } from "@/lib/config";
import type { SocialProvider } from "@/lib/config";
import { failureCode, messageFor } from "@/lib/messages";

const PROVIDER_NAMES: Record<SocialProvider, string> = {
  apple: "Apple",
  google: "Google",
};

export const SignInForm = () => {
  const router = useRouter();
  const params = useSearchParams();
  // An agent sent the person here: the API takes them on once they are in.
  const fromAgent = params.has("client_id");
  const [mode, setMode] = useState<Credentials["mode"]>("sign-in");

  const [password, submit] = useAtom(signInWithPassword, {
    mode: "promiseExit",
  });

  const [social, leave] = useAtom(signInWithProvider, { mode: "promiseExit" });
  const busy = AsyncResult.isWaiting(password) || AsyncResult.isWaiting(social);
  const refused = failureCode(password) ?? failureCode(social);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);

    const exit = await submit({
      email: String(form.get("email") ?? ""),
      mode,
      password: String(form.get("password") ?? ""),
    });

    if (Exit.isSuccess(exit) && !fromAgent) {
      router.push("/agents");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {mode === "create" ? "Create your account" : "Sign in to Gloups"}
        </CardTitle>
        <CardDescription>
          {fromAgent
            ? "An assistant asked to connect to your Gloups. Sign in first, then choose what it may do."
            : "Use the account you have in the Gloups app."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {SOCIAL_PROVIDERS.length > 0 && (
          <>
            <div className="grid gap-3">
              {SOCIAL_PROVIDERS.map((provider) => (
                <Button
                  key={provider}
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    await leave(provider);
                  }}
                >
                  Continue with {PROVIDER_NAMES[provider]}
                </Button>
              ))}
            </div>
            <div className="text-muted-foreground flex items-center gap-3 text-xs">
              <Separator className="flex-1" />
              or with your email
              <Separator className="flex-1" />
            </div>
          </>
        )}
        <form className="grid gap-4" onSubmit={onSubmit}>
          <div className="grid gap-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              disabled={busy}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete={
                mode === "create" ? "new-password" : "current-password"
              }
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={PASSWORD_MAX_LENGTH}
              required
              disabled={busy}
            />
          </div>
          {refused !== null && (
            <p role="alert" className="text-destructive text-sm">
              {messageFor(refused)}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {mode === "create" ? "Create account" : "Sign in"}
          </Button>
        </form>
      </CardContent>
      <CardFooter className="text-muted-foreground justify-center text-sm">
        {mode === "create" ? "Already have an account?" : "New to Gloups?"}
        <Button
          type="button"
          variant="link"
          className="h-auto px-0"
          onClick={() => setMode(mode === "create" ? "sign-in" : "create")}
        >
          {mode === "create" ? "Sign in" : "Create an account"}
        </Button>
      </CardFooter>
    </Card>
  );
};
