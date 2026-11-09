import type { Metadata } from "next";
import { Suspense } from "react";

import { Wordmark } from "@/components/wordmark";

import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <>
      <Wordmark />
      <Suspense>
        <SignInForm />
      </Suspense>
    </>
  );
}
